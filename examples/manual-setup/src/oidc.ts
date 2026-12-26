import { oidcSpa } from "oidc-spa/react";
import { z } from "zod";
import avatarFallbackSvgUrl from "./assets/userPictureFallback.svg";

// App-specific user model exposed by `useOidc()`.
// Shape it around the information the UI needs to render.
export type User_client = {
    displayName: string;
    avatarImgUrl: string;
};

export const { useOidc, useAutoLogout, getOidc, withLoginEnforced } = oidcSpa
    .withClientOnly()
    .withUser<User_client>(async ({ isMock, idTokenClaims }) => {
        if (isMock) {
            const user_mock: User_client = {
                displayName: "John Doe",
                avatarImgUrl: avatarFallbackSvgUrl
            };
            return user_mock;
        }

        const { name, picture } = z
            .object({
                name: z.string(),
                picture: z.string().optional()
            })
            .parse(idTokenClaims);

        const user: User_client = {
            displayName: name,
            avatarImgUrl: picture || avatarFallbackSvgUrl
        };

        return user;
    })
    .withRuntimeConfigs(async () => {
        switch (process.env.PUBLIC_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    isUserInitiallyLoggedIn: true
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_KEYCLOAK_ISSUER_URI!,
                    clientId: process.env.PUBLIC_KEYCLOAK_CLIENT_ID!,
                    authorizationParams: kcThemeParams,
                    debugLogs: true
                };
            case "Keycloak2":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_KEYCLOAK2_ISSUER_URI!,
                    clientId: process.env.PUBLIC_KEYCLOAK2_CLIENT_ID!,
                    authorizationParams: kcThemeParams,
                    debugLogs: true
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_AUTH0_ISSUER_URI!,
                    clientId: process.env.PUBLIC_AUTH0_CLIENT_ID!,
                    authorizationParams: {
                        audience: process.env.PUBLIC_AUTH0_API_IDENTIFIER!
                    },
                    idleSessionLifetimeInSeconds: parseInt(
                        process.env.PUBLIC_AUTH0_SSO_SESSION_IDLE_SECONDS!
                    ),
                    debugLogs: true
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_ENTRA_ISSUER_URI!,
                    clientId: process.env.PUBLIC_ENTRA_CLIENT_ID!,
                    scopes: ["profile", process.env.PUBLIC_ENTRA_API_SCOPE!],
                    debugLogs: true
                };
            default:
                throw new Error("Unknown provider");
        }
    })
    .createUtils();

// This let you transport the language and theme preference of the app over to the Keycloak
// login pages.
const kcThemeParams = () => ({
    // Keycloak standard parameter.
    ui_locales: "en",
    // This is a non standard parameter. See: https://docs.keycloakify.dev/starter-themes/shadcn-ui-tailwind
    "color-scheme": "dark"
});

// Attaches the access token when logged in; otherwise behaves like fetch.
export const fetchWithAuth: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in src/main.earlyInit.ts.
        request.headers.set("Authorization", `Bearer ${await oidc.getAccessToken()}`);
    }

    return fetch(request);
};
