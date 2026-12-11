"use client";

import { oidcSpa } from "oidc-spa/react";
import { z } from "zod";
import { decodeJwt } from "oidc-spa/decode-jwt";
import avatarFallbackSvg from "@/assets/userPictureFallback.svg";

const avatarFallbackSvgUrl: string = avatarFallbackSvg.src;

// App-specific user model exposed by `useOidc()`.
// Shape it around the information the UI needs to render.
export type User_client = {
    displayName: string;
    email: string | undefined;
    avatarImgUrl: string;
    canSeeAdminNavigation: boolean;
};

export const { useOidc, getOidc, withLoginEnforced } = oidcSpa
    .withUser<User_client>(async ({ isMock, idTokenClaims, accessToken }) => {
        if (isMock) {
            const user_mock: User_client = {
                displayName: "John Doe",
                email: "jonh.doe@gmail.com",
                avatarImgUrl: avatarFallbackSvgUrl,
                canSeeAdminNavigation: true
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

        const accessTokenClaims = decodeJwt(accessToken);

        const { roles } = z
            .object({
                roles: z.array(z.string()).optional()
            })
            .parse(accessTokenClaims);

        const user: User_client = {
            displayName: name,
            avatarImgUrl: picture || avatarFallbackSvgUrl,
            email,
            canSeeAdminNavigation: roles?.includes("admin") ?? false
        };

        return user;
    })
    .withRuntimeConfigs(async () => {
        switch (process.env.NEXT_PUBLIC_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    isUserInitiallyLoggedIn: true
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER_URI!,
                    clientId: process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID!,
                    autoLogout_returnToUrl,
                    authorizationParams: kcThemeParams,
                    debugLogs: true
                };
            case "Keycloak2":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_KEYCLOAK2_ISSUER_URI!,
                    clientId: process.env.NEXT_PUBLIC_KEYCLOAK2_CLIENT_ID!,
                    autoLogout_returnToUrl,
                    authorizationParams: kcThemeParams,
                    debugLogs: true
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_AUTH0_ISSUER_URI!,
                    clientId: process.env.NEXT_PUBLIC_AUTH0_CLIENT_ID!,
                    authorizationParams: {
                        audience: process.env.NEXT_PUBLIC_AUTH0_API_IDENTIFIER!
                    },
                    idleSessionLifetimeInSeconds: parseInt(
                        process.env.NEXT_PUBLIC_AUTH0_SSO_SESSION_IDLE_SECONDS!
                    ),
                    autoLogout_returnToUrl,
                    // DPoP is only available for paying Auth0 customer.
                    disableDPoP: true,
                    debugLogs: true
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_ENTRA_ISSUER_URI!,
                    clientId: process.env.NEXT_PUBLIC_ENTRA_CLIENT_ID!,
                    scopes: ["profile", process.env.NEXT_PUBLIC_ENTRA_API_SCOPE!],
                    autoLogout_returnToUrl,
                    debugLogs: true
                };
            default:
                throw new Error("Unknown provider");
        }
    })
    .createUtils();

const autoLogout_returnToUrl = () =>
    `/inactivity-logout?return_url=${encodeURIComponent(location.href)}`;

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
        // oidc-spa's interceptor transparently applies DPoP when supported and enabled in next.config.ts.
        request.headers.set("Authorization", `Bearer ${await oidc.getAccessToken()}`);
    }

    return fetch(request);
};
