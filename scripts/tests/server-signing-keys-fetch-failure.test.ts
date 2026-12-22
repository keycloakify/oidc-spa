import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { oidcSpa } from "../../src/server";
import { createCreateValidateAndGetAccessTokenClaims_rfc9068 } from "../../src/tanstack-start/react/accessTokenValidation_rfc9068";

async function startIssuer(t: TestContext) {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const kid = "key-1";
    const jwk = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };

    const state = { isDown: true, discoveryRequestCount: 0 };

    const server = createServer((req, res) => {
        const isDiscovery = req.url === "/.well-known/openid-configuration";

        if (isDiscovery) {
            state.discoveryRequestCount++;
        }

        if (state.isDown) {
            res.writeHead(502).end();
            return;
        }

        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(isDiscovery ? { jwks_uri: `${issuerUri}/jwks` } : { keys: [jwk] }));
    });

    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());

    const issuerUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const accessToken = await new SignJWT({ sub: "user-1" })
        .setProtectedHeader({ alg: "RS256", kid })
        .setIssuer(issuerUri)
        .setAudience("my-api")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);

    return { issuerUri, accessToken, state };
}

const getRequestParams = (accessToken: string) => ({
    scheme: "Bearer" as const,
    accessToken,
    rejectIfAccessTokenDPoPBound: true as const
});

test("bootstrapAuth() can be called again after a failure", async t => {
    const { issuerUri, accessToken, state } = await startIssuer(t);

    const { bootstrapAuth, validateAndDecodeAccessToken } = oidcSpa.createUtils();

    const bootstrap = () =>
        bootstrapAuth({ implementation: "real", issuerUri, expectedAudience: "my-api" });

    await assert.rejects(bootstrap(), /Failed to fetch openid configuration/);

    state.isDown = false;

    await bootstrap();
    await bootstrap();

    // One failure, one success, then the successful result is reused.
    assert.equal(state.discoveryRequestCount, 2);

    const result = await validateAndDecodeAccessToken(getRequestParams(accessToken));

    assert.equal(result.isSuccess, true);
});

test("The TanStack Start validation recovers when the issuer is reachable again", async t => {
    const { issuerUri, accessToken, state } = await startIssuer(t);

    t.mock.method(console, "warn", () => {});

    const { createValidateAndGetAccessTokenClaims } =
        createCreateValidateAndGetAccessTokenClaims_rfc9068({ expectedAudience: () => "my-api" });

    const { validateAndGetAccessTokenClaims } = createValidateAndGetAccessTokenClaims({
        paramsOfBootstrap: { implementation: "real", issuerUri } as any
    });

    const validate = () => validateAndGetAccessTokenClaims(getRequestParams(accessToken));

    await assert.rejects(validate(), /Failed to fetch openid configuration/);

    state.isDown = false;

    const results = await Promise.all([validate(), validate()]);

    assert.deepEqual(
        results.map(({ isSuccess }) => isSuccess),
        [true, true]
    );
    // Concurrent requests share the same attempt.
    assert.equal(state.discoveryRequestCount, 2);
});
