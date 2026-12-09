import "server-only";
import { oidcSpa, extractRequestAuthContext, type RuntimeConfigs } from "oidc-spa/server";
import { z } from "zod";

// App level representation of a user for the API request handler.
// Shape it to be able to identify the user and it's authorizations.
export type User_server = { id: string; isAdmin: boolean };

// You define what you expect to be the shape of the access token claims.
type AccessTokenClaims = {
    sub: string;
    roles?: string[];
};

const AccessTokenClaims = z.toZod<AccessTokenClaims>()(
    z.object({ sub: z.string(), roles: z.array(z.string()).optional() })
);

async function accessTokenClaimsToUser(accessTokenClaims: AccessTokenClaims): Promise<User_server> {
    return {
        id: accessTokenClaims.sub,
        isAdmin: accessTokenClaims.roles?.includes("admin") ?? false
    };
}

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(AccessTokenClaims)
    .withRuntimeConfigs(async (): Promise<RuntimeConfigs<AccessTokenClaims>> => {
        switch (process.env.NEXT_PUBLIC_OIDC_PROVIDER) {
            case "mock":
                return {
                    mode: "mock",
                    accessTokenClaims_mock: { sub: "mock-user-id", roles: ["admin"] }
                };
            case "Keycloak":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["KEYCLOAK_EXPECTED_ACCESS_TOKEN_AUDIENCE"]!
                    }
                };
            case "Keycloak2":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_KEYCLOAK2_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "introspection endpoint",
                        clientId: process.env["KEYCLOAK2_API_CLIENT_ID"]!,
                        clientSecret: process.env["KEYCLOAK2_API_CLIENT_SECRET"]!
                    }
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_AUTH0_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env.NEXT_PUBLIC_AUTH0_API_IDENTIFIER!
                    }
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.NEXT_PUBLIC_ENTRA_ISSUER_URI!,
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

export async function getUser_next(req: Request): Promise<User_server | Response> {
    const context = extractRequestAuthContext({ request: req, trustProxy: true });
    if (context === undefined) {
        return Response.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!context.isWellFormed) {
        return Response.json({ error: "Malformed authentication headers." }, { status: 400 });
    }
    const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);
    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        return Response.json(
            { error: "Could not authenticate request." },
            { status: result.recommendedHttpErrorStatusCode }
        );
    }
    return accessTokenClaimsToUser(result.accessTokenClaims);
}

import { TRPCError } from "@trpc/server";

export async function getUser_trpc(req: Request): Promise<User_server> {
    const context = extractRequestAuthContext({ request: req, trustProxy: true });

    if (context === undefined) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Authentication required." });
    }
    if (!context.isWellFormed) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Malformed authentication headers." });
    }

    const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);

    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        throw new TRPCError({
            code: (() => {
                switch (result.recommendedHttpErrorStatusCode) {
                    case 401:
                        return "UNAUTHORIZED";
                    case 500:
                        return "INTERNAL_SERVER_ERROR";
                    case 503:
                        return "SERVICE_UNAVAILABLE";
                }
            })(),
            message: "Could not authenticate request."
        });
    }

    return accessTokenClaimsToUser(result.accessTokenClaims);
}

export async function getUser_rsc(accessToken: string): Promise<User_server> {
    const result = await validateAndGetAccessTokenClaims({
        scheme: "Bearer",
        accessToken,
        // NOTE: In this context we can't attach or verify the DPoP proof.
        rejectIfAccessTokenDPoPBound: false
    });

    if (!result.isSuccess) {
        console.warn(result.debugErrorMessage);
        // NOTE: Could use experimental next's import { unauthorized } from "next/navigation";
        throw new Error(`${result.recommendedHttpErrorStatusCode}: Could not authenticate request.`);
    }

    return accessTokenClaimsToUser(result.accessTokenClaims);
}
