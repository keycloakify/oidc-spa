import { oidcSpa, extractRequestAuthContext, type RuntimeConfigs } from "oidc-spa/server";
import { z } from "zod";

export type User_server = { id: string };

// Entra ID includes delegated permissions in the scp claim.
type AccessTokenClaims = {
    sub: string;
    oid?: string;
    scp?: string;
};

const AccessTokenClaims = z.toZod<AccessTokenClaims>()(
    z.object({ sub: z.string(), oid: z.string().optional(), scp: z.string().optional() })
);

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(AccessTokenClaims)
    .withRuntimeConfigs(async (): Promise<RuntimeConfigs<AccessTokenClaims>> => {
        switch (process.env.VITE_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    accessTokenClaims_mock: { sub: "mock-user-id" }
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: process.env.VITE_KEYCLOAK_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["KEYCLOAK_HONO_EXPECTED_ACCESS_TOKEN_AUDIENCE"]!
                    }
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.VITE_AUTH0_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env.VITE_AUTH0_HONO_API_IDENTIFIER!
                    }
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.VITE_ENTRA_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["ENTRA_HONO_API_CLIENT_ID"]!
                    }
                };
            default:
                throw new Error("Unknown OIDC_PROVIDER. Choose a provider in .env.");
        }
    })
    .createUtils();

import { HTTPException } from "hono/http-exception";

export async function getUser_hono(req: import("hono").HonoRequest): Promise<User_server> {
    const context = extractRequestAuthContext({ request: req, trustProxy: true });

    if (context === undefined) {
        throw new HTTPException(401, { message: "Authentication required." });
    }
    if (!context.isWellFormed) {
        throw new HTTPException(400, { message: "Malformed authentication headers." });
    }

    const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);

    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        throw new HTTPException(result.recommendedHttpErrorStatusCode, {
            message: "Could not authenticate request."
        });
    }

    const { sub, oid, scp } = result.accessTokenClaims;
    if (process.env.VITE_OIDC_PROVIDER === "EntraID") {
        if (!oid || !scp?.split(" ").includes("access_as_user")) {
            throw new HTTPException(403, { message: "Expected a delegated access_as_user token." });
        }
        // In one Entra tenant, oid identifies the same user across APIs. sub can differ.
        return { id: oid };
    }

    return { id: sub };
}
