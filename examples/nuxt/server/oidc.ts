import { createError, useRuntimeConfig } from "nuxt/server";
import { oidcSpa, extractRequestAuthContext, type RuntimeConfigs } from "oidc-spa/server";
import { z } from "zod";

// App-specific user model exposed to the backend request handler.
// Shape it around what you need to identify and authorize the user.
export type User_server = {
    id: string;
    isAdmin: boolean;
};

// You define what you expect to be the shape of the access token claims.
type AccessTokenClaims = {
    sub: string;
    roles?: string[];
};

const AccessTokenClaims = z.toZod<AccessTokenClaims>()(
    z.object({ sub: z.string(), roles: z.array(z.string()).optional() })
);

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(AccessTokenClaims)
    .withRuntimeConfigs(async (): Promise<RuntimeConfigs<AccessTokenClaims>> => {
        const config = useRuntimeConfig();
        switch (config.public.oidcProvider) {
            case "mock":
                return {
                    mode: "mock",
                    accessTokenClaims_mock: {
                        sub: "mock-user-id",
                        roles: ["admin"]
                    }
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: config.public.keycloakIssuerUri,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: config.keycloakExpectedAccessTokenAudience
                    }
                };
            case "Keycloak2":
                return {
                    mode: "real",
                    issuerUri: config.public.keycloak2IssuerUri,
                    accessTokenValidation: {
                        method: "introspection endpoint",
                        clientId: config.keycloak2ApiClientId,
                        clientSecret: config.keycloak2ApiClientSecret
                    }
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: config.public.auth0IssuerUri,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: config.public.auth0ApiIdentifier
                    }
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: config.public.entraIssuerUri,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: config.entraApiClientId
                    }
                };
            default:
                throw new Error("Unknown provider");
        }
    })
    .createUtils();

async function accessTokenClaimsToUser(accessTokenClaims: AccessTokenClaims): Promise<User_server> {
    return { id: accessTokenClaims.sub, isAdmin: accessTokenClaims.roles?.includes("admin") ?? false };
}

export async function getUser(req: Request): Promise<User_server> {
    const context = extractRequestAuthContext({ request: req, trustProxy: true });
    if (context === undefined) {
        throw createError({ status: 401, statusText: "Authentication required." });
    }
    if (!context.isWellFormed) {
        throw createError({ status: 400, statusText: "Malformed authentication headers." });
    }
    const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);
    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        throw createError({
            status: result.recommendedHttpErrorStatusCode,
            statusText: "Could not authenticate request."
        });
    }
    return accessTokenClaimsToUser(result.accessTokenClaims);
}
