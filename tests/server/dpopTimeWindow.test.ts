import { strict as assert } from "node:assert";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT } from "jose";
import { oidcSpa } from "../../src/server";

test("DPoP proof timing matches Keycloak and preserves replay protection", async t => {
    const issuerUri = "https://idp.example";
    const accessToken = "opaque-access-token";
    const url = "https://api.example/todos";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    const jkt = await calculateJwkThumbprint(jwk);
    const baseline = Math.floor(Date.now() / 1000);
    let now = baseline * 1_000 + 1;

    t.mock.method(Date, "now", () => now);
    t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
        if (String(input).endsWith("/.well-known/openid-configuration")) {
            return Response.json({ introspection_endpoint: `${issuerUri}/introspect` });
        }
        assert.equal(String(input), `${issuerUri}/introspect`);
        return Response.json({
            active: true,
            iss: issuerUri,
            sub: "alice",
            exp: baseline + 300,
            cnf: { jkt }
        });
    });

    function validator() {
        const { validateAndGetAccessTokenClaims } = oidcSpa
            .withRuntimeConfigs({
                mode: "real",
                issuerUri,
                accessTokenValidation: {
                    method: "introspection endpoint",
                    clientId: "api",
                    clientSecret: "test-secret"
                }
            })
            .createUtils();
        return (dpopProof: string) =>
            validateAndGetAccessTokenClaims({
                scheme: "DPoP",
                accessToken,
                dpopProof,
                expectedHtu: url,
                expectedHtm: "GET"
            });
    }

    function proof(iat: number) {
        return new SignJWT({
            htm: "GET",
            htu: url,
            ath: createHash("sha256").update(accessToken).digest("base64url")
        })
            .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
            .setIssuedAt(iat)
            .setJti(randomUUID())
            .sign(privateKey);
    }

    for (const delta of [-25, 0, 15]) {
        await t.test(`accepts a proof with iat ${delta} seconds from server time`, async () => {
            assert.equal((await validator()(await proof(baseline + delta))).isSuccess, true);
        });
    }

    for (const [delta, message] of [
        [-26, "DPoP proof iat too old"],
        [16, "DPoP proof iat is in the future"]
    ] as const) {
        await t.test(`rejects a proof with iat ${delta} seconds from server time`, async () => {
            const result = await validator()(await proof(baseline + delta));
            assert.equal(result.isSuccess, false);
            assert.equal(result.debugErrorMessage, message);
        });
    }

    await t.test("a future-dated proof stays recorded until its acceptance window closes", async () => {
        const validate = validator();
        // Prime cleanup before the first proof, so another cleanup can run near its final valid second.
        now = (baseline - 1) * 1_000;
        assert.equal((await validate(await proof(baseline - 1))).isSuccess, true);

        now = baseline * 1_000 + 1;
        const futureProof = await proof(baseline + 15);
        assert.equal((await validate(futureProof)).isSuccess, true);

        now = baseline * 1_000 + 40_500;
        // A fresh proof triggers cleanup while the original proof is still within the 25-second age limit.
        assert.equal((await validate(await proof(baseline + 40))).isSuccess, true);
        const replay = await validate(futureProof);
        assert.equal(replay.isSuccess, false);
        assert.equal(replay.debugErrorMessage, "DPoP proof replayed");
    });
});
