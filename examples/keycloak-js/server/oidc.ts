import { oidcSpa, extractRequestAuthContext } from "oidc-spa/server";
import { z } from "zod";

export type User_server = { id: string };

const AccessTokenClaims = z.object({
    sub: z.string()
});

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(AccessTokenClaims)
    .withRuntimeConfigs(() => ({
        mode: "real",
        issuerUri: `${process.env.VITE_KEYCLOAK_URL}/realms/${process.env.VITE_KEYCLOAK_REALM}`,
        accessTokenValidation: {
            method: "offline JWT validation",
            expectedAudience: process.env.KEYCLOAK_EXPECTED_ACCESS_TOKEN_AUDIENCE!
        }
    }))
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

    const { sub } = result.accessTokenClaims;
    return { id: sub };
}
