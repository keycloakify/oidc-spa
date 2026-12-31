import { useState, useEffect, useSyncExternalStore, type ComponentType } from "react";
import { oidcSpa, OidcInitializationError, type Oidc } from "oidc-spa/client";
import { z } from "zod";
import { assert } from "tsafe";
import avatarFallbackSvgUrl from "./assets/userPictureFallback.svg";

export type User_client = {
    displayName: string;
    email: string | undefined;
    avatarImgUrl: string;
};

export const { getOidc } = oidcSpa
    .withUser<User_client>(({ isMock, idTokenClaims }) => {
        if (isMock) {
            return {
                displayName: "John Doe",
                email: "john.doe@example.com",
                avatarImgUrl: avatarFallbackSvgUrl
            };
        }

        const { name, picture, email } = z
            .object({
                name: z.string(),
                picture: z.string().optional(),
                email: z.string().optional()
            })
            .parse(idTokenClaims);

        return {
            displayName: name,
            email,
            avatarImgUrl: picture || avatarFallbackSvgUrl
        };
    })
    .withRuntimeConfigs(() => {
        if (import.meta.env.VITE_OIDC_MOCK === "true") {
            return {
                mode: "mock",
                isUserInitiallyLoggedIn: true,
                issuerUri_mock: "https://mock.example.com" // Hide Keycloak-specific account actions.
            };
        }

        return {
            mode: "real",
            issuerUri: import.meta.env.VITE_OIDC_ISSUER_URI!,
            clientId: import.meta.env.VITE_OIDC_CLIENT_ID!,
            authorizationParams: {
                ui_locales: "en",
                "color-scheme": "dark" // Supported by our custom Keycloakify theme.
            },
            debugLogs: true
        };
    })
    .createUtils();

let oidc_global: Oidc<User_client> | undefined;
let user_current: User_client | undefined;

// Called once, before rendering the app. Login and logout both reload the page,
// so isUserLoggedIn is constant for the lifetime of this document.
export async function initOidc() {
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        user_current = await oidc.getUser();

        // The user's profile can still change, for example when tokens are renewed.
        oidc.subscribeToUserChange(({ user: updatedUser }) => {
            user_current = updatedUser;
        });
    }

    oidc_global = oidc;
}

export function getOidcSync() {
    assert(oidc_global !== undefined, "Await initOidc() before calling getOidcSync().");
    return oidc_global;
}

export function useUser() {
    const oidc = getOidcSync();

    assert(
        oidc.isUserLoggedIn,
        "User should have been established as logged in before calling useUser()."
    );

    const user = useSyncExternalStore(
        onStoreChange => {
            const { unsubscribeFromUserChange } = oidc.subscribeToUserChange(() => onStoreChange());

            return unsubscribeFromUserChange;
        },
        () => {
            assert(user_current !== undefined);
            return user_current;
        }
    );

    return user;
}

export function withLoginEnforced(params: {
    component: ComponentType;
    pendingComponent: ComponentType;
    errorComponent: ComponentType<{ oidcInitializationError: OidcInitializationError }>;
}) {
    const {
        component: Component,
        pendingComponent: PendingComponent,
        errorComponent: ErrorComponent
    } = params;

    return function ComponentWithLoginRequired() {
        const oidc = getOidcSync();
        const [error, setError] = useState(oidc.initializationError);

        useEffect(() => {
            if (oidc.isUserLoggedIn) {
                return;
            }

            if (oidc.initializationError !== undefined) {
                return;
            }

            (async () => {
                try {
                    // React Router has already navigated to the protected URL. If the user
                    // presses Back on the login page, oidc-spa can take them back to a
                    // public page instead of immediately triggering login again.
                    await oidc.login({ doesCurrentHrefEnforceLogin: true });
                    // A successful login redirects the browser, so this promise never resolves.
                } catch (error) {
                    assert(error instanceof OidcInitializationError);
                    setError(error);
                }
            })();
        }, []);

        if (error !== undefined) {
            return <ErrorComponent oidcInitializationError={error} />;
        }

        if (!oidc.isUserLoggedIn) {
            return <PendingComponent />;
        }

        return <Component />;
    };
}

export const fetchWithAuth: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = getOidcSync();

    if (oidc.isUserLoggedIn) {
        request.headers.set("Authorization", `Bearer ${await oidc.getAccessToken()}`);
    }

    return fetch(request);
};
