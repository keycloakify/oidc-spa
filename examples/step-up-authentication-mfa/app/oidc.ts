import { oidcSpa } from "oidc-spa/react";
import { z } from "zod";
import { href } from "react-router";
import avatarFallbackSvgUrl from "./assets/userPictureFallback.svg";

// App-specific user model exposed by `useOidc()`.
// Shape it around the information the UI needs to render.
export type User_client = {
    displayName: string;
    email: string | undefined;
    avatarImgUrl: string;
    hasEidas2Acr: boolean;
    hasSecondFactor: () => Promise<boolean>;
};

export const { useOidc, getOidc, enforceLogin } = oidcSpa
    .withUser<User_client>(async ({ idTokenClaims }) => {
        const { name, picture, email, acr } = z
            .object({
                name: z.string(),
                picture: z.string().optional(),
                email: z.string().optional(),
                acr: z.string().optional()
            })
            .parse(idTokenClaims);

        return {
            displayName: name,
            email,
            avatarImgUrl: picture ?? avatarFallbackSvgUrl,
            hasEidas2Acr: acr === "eidas2",
            hasSecondFactor: getHasSecondFactor
        };
    })
    .withRuntimeConfigs(() => ({
        mode: "real",
        issuerUri: import.meta.env.VITE_KEYCLOAK_ISSUER_URI!,
        clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID!,
        autoLogout_returnToUrl: `${href("/inactivity-logout")}?return_url=${encodeURIComponent(
            location.href
        )}`,
        authorizationParams: ({ isNonInteractive }) =>
            isNonInteractive
                ? {}
                : {
                      ui_locales: "en",
                      "color-scheme": "dark"
                  },
        debugLogs: true
    }))
    .createUtils();

// Attaches the access token when logged in; otherwise behaves like fetch.
export const fetchWithAuth: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${await oidc.getAccessToken()}`);
    }

    return fetch(request);
};

async function getHasSecondFactor(): Promise<boolean> {
    const oidc = await getOidc({ assert: "user logged in" });

    const response = await fetchWithAuth(`${oidc.issuerUri}/account/credentials`, {
        headers: { Accept: "application/json" }
    });

    if (!response.ok) throw response;

    const credentials = z
        .array(z.object({ type: z.string(), userCredentialMetadatas: z.array(z.unknown()) }))
        .parse(await response.json());

    return credentials.some(
        ({ type, userCredentialMetadatas }) =>
            (type === "webauthn" || type === "otp") && userCredentialMetadatas.length > 0
    );
}
