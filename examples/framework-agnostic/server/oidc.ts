import { oidcSpa, extractRequestAuthContext } from "oidc-spa/server";
import { z } from "zod";

export type User_server = { id: string };

export const { validateAndGetAccessTokenClaims } = oidcSpa
    .withAccessTokenClaimsSchema(z.object({ sub: z.string() }))
    .withRuntimeConfigs(() => {
        if (process.env.VITE_OIDC_MOCK === "true") {
            return { mode: "mock", accessTokenClaims_mock: { sub: "mock-user-id" } };
        }

        return {
            mode: "real",
            issuerUri: process.env.VITE_OIDC_ISSUER_URI!,
            accessTokenValidation: {
                method: "offline JWT validation",
                expectedAudience: process.env.OIDC_EXPECTED_ACCESS_TOKEN_AUDIENCE!
            }
        };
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

    return { id: result.accessTokenClaims.sub };
}
