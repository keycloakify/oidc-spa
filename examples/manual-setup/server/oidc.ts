import { oidcSpa, extractRequestAuthContext, type RuntimeConfigs } from "oidc-spa/server";
import { z } from "zod";

// App level representation of a user for the API request handler.
// Shape it to be able to identify the user and it's authorizations.
export type User_server = { id: string };

// You define what you expect to be the shape of the access token claims.
type AccessTokenClaims = {
    sub: string;
};

const AccessTokenClaims = z.toZod<AccessTokenClaims>()(z.object({ sub: z.string() }));

async function accessTokenClaimsToUser(accessTokenClaims: AccessTokenClaims): Promise<User_server> {
    return { id: accessTokenClaims.sub };
}

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(AccessTokenClaims)
    .withRuntimeConfigs(async (): Promise<RuntimeConfigs<AccessTokenClaims>> => {
        switch (process.env.PUBLIC_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    accessTokenClaims_mock: { sub: "mock-user-id" }
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_KEYCLOAK_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["KEYCLOAK_EXPECTED_ACCESS_TOKEN_AUDIENCE"]!
                    }
                };
            case "Keycloak2":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_KEYCLOAK2_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "introspection endpoint",
                        clientId: process.env["KEYCLOAK2_API_CLIENT_ID"]!,
                        clientSecret: process.env["KEYCLOAK2_API_CLIENT_SECRET"]!
                    }
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_AUTH0_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env.PUBLIC_AUTH0_API_IDENTIFIER!
                    }
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.PUBLIC_ENTRA_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["ENTRA_API_CLIENT_ID"]!
                    }
                };
            default:
                throw new Error("Unknown OIDC_PROVIDER. Choose a provider in .env.");
        }
    })
    .createUtils();

export async function getUser_express(
    req: import("express").Request,
    res: import("express").Response
): Promise<User_server> {
    const context = extractRequestAuthContext({ request: req, trustProxy: true });

    const bail = (statusCode: number, message: string) => {
        res.status(statusCode).json({ error: message });
        return new Promise<never>(() => {});
    };

    if (context === undefined) {
        return bail(401, "Authentication required.");
    }
    if (!context.isWellFormed) {
        return bail(400, "Malformed authentication headers.");
    }

    const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);

    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        return bail(result.recommendedHttpErrorStatusCode, "Could not authenticate request.");
    }

    return accessTokenClaimsToUser(result.accessTokenClaims);
}
