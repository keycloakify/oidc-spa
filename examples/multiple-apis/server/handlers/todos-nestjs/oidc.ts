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
                        expectedAudience: process.env["KEYCLOAK_NESTJS_EXPECTED_ACCESS_TOKEN_AUDIENCE"]!
                    }
                };
            case "Auth0":
                return {
                    mode: "real",
                    issuerUri: process.env.VITE_AUTH0_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env.VITE_AUTH0_NESTJS_API_IDENTIFIER!
                    }
                };
            case "EntraID":
                return {
                    mode: "real",
                    issuerUri: process.env.VITE_ENTRA_ISSUER_URI!,
                    accessTokenValidation: {
                        method: "offline JWT validation",
                        expectedAudience: process.env["ENTRA_NESTJS_API_CLIENT_ID"]!
                    }
                };
            default:
                throw new Error("Unknown OIDC_PROVIDER. Choose a provider in .env.");
        }
    })
    .createUtils();

import { HttpException, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { NodeRequest } from "@nestjs/platform-node";

export type AuthenticatedRequest = NodeRequest & { user: User_server };

@Injectable()
export class AuthGuard implements CanActivate {
    async canActivate(executionContext: ExecutionContext) {
        const req = executionContext.switchToHttp().getRequest<AuthenticatedRequest>();
        const context = extractRequestAuthContext({ request: req, trustProxy: true });

        if (context === undefined) {
            throw new HttpException("Authentication required.", 401);
        }
        if (!context.isWellFormed) {
            throw new HttpException("Malformed authentication headers.", 400);
        }

        const result = await validateAndGetAccessTokenClaims(context.accessTokenAndMetadata);

        if (!result.isSuccess) {
            console.warn(result.debugErrorMessage);
            throw new HttpException(
                "Could not authenticate request.",
                result.recommendedHttpErrorStatusCode
            );
        }

        const { sub, oid, scp } = result.accessTokenClaims;
        if (process.env.VITE_OIDC_PROVIDER === "EntraID") {
            if (!oid || !scp?.split(" ").includes("access_as_user")) {
                throw new HttpException("Expected a delegated access_as_user token.", 403);
            }
            // In one Entra tenant, oid identifies the same user across APIs. sub can differ.
            req.user = { id: oid };
        } else {
            req.user = { id: sub };
        }
        return true;
    }
}
