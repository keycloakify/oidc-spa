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
};

export const { useOidc, getOidc, enforceLogin } = oidcSpa
    .withUser<User_client>(async ({ isMock, idTokenClaims }) => {
        if (isMock) {
            const user_mock: User_client = {
                displayName: "John Doe",
                email: "john.doe@gmail.com",
                avatarImgUrl: avatarFallbackSvgUrl
            };
            return user_mock;
        }

        const { name, picture, email } = z
            .object({
                name: z.string(),
                picture: z.string().optional(),
                email: z.string().optional()
            })
            .parse(idTokenClaims);

        const user: User_client = {
            displayName: name,
            avatarImgUrl: picture || avatarFallbackSvgUrl,
            email
        };

        return user;
    })
    .withRuntimeConfigs(async () => {
        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    isUserInitiallyLoggedIn: true
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: import.meta.env.VITE_KEYCLOAK_ISSUER_URI!,
                    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID!,
                    autoLogout_returnToUrl,
                    authorizationParams: kcThemeParams,
                    debugLogs: true
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: import.meta.env.VITE_AUTH0_ISSUER_URI!,
                    clientId: import.meta.env.VITE_AUTH0_CLIENT_ID!,
                    autoLogout_returnToUrl,
                    idleSessionLifetimeInSeconds: parseInt(
                        import.meta.env.VITE_AUTH0_SSO_SESSION_IDLE_SECONDS!
                    ),
                    // This Auth0 tenant does not support DPoP.
                    disableDPoP: true,
                    debugLogs: true
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: import.meta.env.VITE_ENTRA_ISSUER_URI!,
                    clientId: import.meta.env.VITE_ENTRA_CLIENT_ID!,
                    autoLogout_returnToUrl,
                    debugLogs: true
                };
            default:
                throw new Error("Unknown provider");
        }
    })
    .createUtils();

const autoLogout_returnToUrl = () =>
    `${href("/inactivity-logout")}?return_url=${encodeURIComponent(location.href)}`;

// This let you transport the language and theme preference of the app over to the Keycloak
// login pages.
const kcThemeParams = () => ({
    // Keycloak standard parameter.
    ui_locales: "en",
    // This is a non standard parameter. See: https://docs.keycloakify.dev/starter-themes/shadcn-ui-tailwind
    "color-scheme": "dark"
});

// Sign in once. Request a separate access token for each API when needed.
// oidc-spa caches tokens separately for each set of scopes and authorization parameters.

export const fetchWithAuth_express: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-express"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_EXPRESS_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_EXPRESS_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};

export const fetchWithAuth_koa: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-koa"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_KOA_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_KOA_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};

export const fetchWithAuth_fastify: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-fastify"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_FASTIFY_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_FASTIFY_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};

export const fetchWithAuth_hono: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-hono"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_HONO_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_HONO_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};

export const fetchWithAuth_nestJs: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-nestjs"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_NESTJS_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_NESTJS_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};

export const fetchWithAuth_tRPC: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const oidc = await getOidc();

    if (oidc.isUserLoggedIn) {
        let accessToken: string;

        switch (import.meta.env.VITE_OIDC_PROVIDER) {
            case "mock":
                accessToken = await oidc.getAccessToken();
                break;
            case "Keycloak":
                accessToken = await oidc.getAccessToken({ scopes: ["resource:todo-api-trpc"] });
                break;
            case "Auth0":
                accessToken = await oidc.getAccessToken({
                    authorizationParams: { audience: import.meta.env.VITE_AUTH0_TRPC_API_IDENTIFIER! }
                });
                break;
            case "EntraID":
                accessToken = await oidc.getAccessToken({
                    scopes: ["profile", import.meta.env.VITE_ENTRA_TRPC_API_SCOPE!]
                });
                break;
            default:
                throw new Error("Unknown provider");
        }

        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
        request.headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(request);
};
