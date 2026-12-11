import { strict as assert } from "node:assert";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT } from "jose";
import { extractRequestAuthContext, oidcSpa } from "../../src/server";

test("request authentication memoization preserves DPoP replay protection", async t => {
    const issuerUri = "https://idp.example";
    const accessToken = "opaque-access-token";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    const jkt = await calculateJwkThumbprint(jwk);
    let introspectionCalls = 0;

    t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/.well-known/openid-configuration")) {
            return Response.json({ introspection_endpoint: `${issuerUri}/introspect` });
        }
        assert.equal(url, `${issuerUri}/introspect`);
        assert.equal(new URLSearchParams(String(init?.body)).get("token"), accessToken);
        introspectionCalls++;
        return Response.json({
            active: true,
            iss: issuerUri,
            sub: "alice",
            exp: Math.floor(Date.now() / 1000) + 300,
            cnf: { jkt }
        });
    });

    function validator(issuer = issuerUri) {
        const { validateAndGetAccessTokenClaims } = oidcSpa
            .withRuntimeConfigs({
                mode: "real",
                issuerUri: issuer,
                accessTokenValidation: {
                    method: "introspection endpoint",
                    clientId: "api",
                    clientSecret: "test-secret"
                }
            })
            .createUtils();
        return validateAndGetAccessTokenClaims;
    }

    async function request(url = "https://api.example/todos") {
        const proof = await new SignJWT({
            htm: "GET",
            htu: url,
            ath: createHash("sha256").update(accessToken).digest("base64url")
        })
            .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
            .setIssuedAt()
            .setJti(randomUUID())
            .sign(privateKey);
        return new Request(url, {
            headers: { Authorization: `DPoP ${accessToken}`, DPoP: proof }
        });
    }

    function metadata(request: Request, trustProxy = true) {
        const context = extractRequestAuthContext({ request, trustProxy });
        assert(context?.isWellFormed);
        return context.accessTokenAndMetadata;
    }

    await t.test("concurrent and subsequent validations of one request share the result", async () => {
        const validate = validator();
        const req = await request();
        const before = introspectionCalls;
        const results = await Promise.all([validate(metadata(req)), validate(metadata(req))]);
        assert(results.every(result => result.isSuccess));
        assert.equal((await validate(metadata(req))).isSuccess, true);
        assert.equal(introspectionCalls - before, 1);
    });

    await t.test("another request carrying the same proof is rejected", async () => {
        const validate = validator();
        const req = await request();
        assert.equal((await validate(metadata(req))).isSuccess, true);
        const replay = await validate(metadata(new Request(req)));
        assert.equal(replay.isSuccess, false);
        assert.equal(replay.recommendedHttpErrorStatusCode, 401);
        assert.equal(replay.debugErrorMessage, "DPoP proof replayed");
    });

    await t.test("fresh proofs with the same access token remain valid", async () => {
        const validate = validator();
        const first = await request();
        const second = await request();
        assert.equal((await validate(metadata(first))).isSuccess, true);
        assert.equal((await validate(metadata(second))).isSuccess, true);
    });

    await t.test(
        "reconstructing metadata loses memoization and still rejects a used proof",
        async () => {
            const validate = validator();
            const params = metadata(await request());
            assert.equal((await validate(params)).isSuccess, true);
            const copied = await validate({ ...params });
            assert.equal(copied.isSuccess, false);
            assert.equal(copied.debugErrorMessage, "DPoP proof replayed");
        }
    );

    await t.test("validator instances do not reuse each other's decisions", async () => {
        const params = metadata(await request());
        assert.equal((await validator()(params)).isSuccess, true);
        const otherIssuer = await validator("https://another-idp.example")(params);
        assert.equal(otherIssuer.isSuccess, false);
        assert.match(otherIssuer.debugErrorMessage!, /issuerUri/);
    });

    await t.test("proxy policies preserve separate extraction identities and URLs", async () => {
        const req = new Request("http://internal.example/todos?filter=active", {
            headers: {
                Authorization: `DPoP ${accessToken}`,
                DPoP: "proof",
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example"
            }
        });
        const trusted = metadata(req, true);
        const untrusted = metadata(req, false);
        assert(trusted.scheme === "DPoP");
        assert(untrusted.scheme === "DPoP");
        assert.equal(trusted.expectedHtu, "https://public.example/todos");
        assert.equal(untrusted.expectedHtu, "http://internal.example/todos");
        assert.strictEqual(metadata(req, true), trusted);
        assert.strictEqual(metadata(req, false), untrusted);
        assert.notStrictEqual(trusted, untrusted);
    });

    await t.test("a proof for the public URL validates after a proxy strips its prefix", async () => {
        const validate = validator();
        const publicRequest = await request("https://api.example/app/todos");
        const headers = new Headers(publicRequest.headers);
        headers.set("X-Forwarded-Proto", "https");
        headers.set("X-Forwarded-Host", "api.example");
        headers.set("X-Forwarded-Prefix", "/app");
        const proxied = new Request("http://internal:8080/todos?filter=active", { headers });

        assert.equal((await validate(metadata(proxied))).isSuccess, true);
        const replay = await validate(metadata(new Request(proxied)));
        assert.equal(replay.isSuccess, false);
        assert.equal(replay.debugErrorMessage, "DPoP proof replayed");

        const differentPath = await validate(
            metadata(new Request("http://internal:8080/other", { headers }))
        );
        assert.equal(differentPath.isSuccess, false);
        assert.match(differentPath.debugErrorMessage!, /htu claim does not match/);
    });
});

test("trusted proxy URL reconstruction works across request adapters", async t => {
    const cases: {
        name: string;
        url?: string;
        headers: Record<string, string>;
        expected: string;
    }[] = [
        {
            name: "drops the internal port when the forwarded host has none",
            headers: { "X-Forwarded-Proto": "https", "X-Forwarded-Host": "public.example" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "supports quoted RFC Forwarded hosts and IPv6",
            headers: { Forwarded: 'for="[2001:db8::1]:4321";proto=https;host="[2001:db8::2]"' },
            expected: "https://[2001:db8::2]/api/todos"
        },
        {
            name: "reads available Forwarded parameters across proxy hops",
            headers: {
                Forwarded: 'for=192.0.2.1, for=192.0.2.2; HOST = "public.example" ; PROTO = "HTTPS"'
            },
            expected: "https://public.example/api/todos"
        },
        {
            name: "ignores parameter-like text inside quoted Forwarded values",
            headers: {
                Forwarded: 'for="client;host=wrong.example;proto=http";host=public.example;proto=https'
            },
            expected: "https://public.example/api/todos"
        },
        {
            name: "preserves the first proxy's origin",
            headers: { Forwarded: "proto=https;host=public.example, proto=http;host=internal:9000" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "falls back to X-Forwarded headers for invalid Forwarded values",
            headers: {
                Forwarded: 'proto=invalid;host="bad host"',
                "X-Forwarded-Proto": '"https", http',
                "X-Forwarded-Host": '"public.example", internal'
            },
            expected: "https://public.example/api/todos"
        },
        {
            name: "preserves an explicit public port over X-Forwarded-Port",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example:8443",
                "X-Forwarded-Port": "443"
            },
            expected: "https://public.example:8443/api/todos"
        },
        {
            name: "preserves an explicit default public port over X-Forwarded-Port",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example:443",
                "X-Forwarded-Port": "8443"
            },
            expected: "https://public.example/api/todos"
        },
        {
            name: "supports a separate public port",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Port": "8443, 8080"
            },
            expected: "https://public.example:8443/api/todos"
        },
        {
            name: "does not discard a public port when only the protocol is forwarded",
            url: "http://public.example:8443/api/todos",
            headers: { "X-Forwarded-Proto": "https" },
            expected: "https://public.example:8443/api/todos"
        },
        {
            name: "restores a stripped prefix",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Prefix": "/app/"
            },
            expected: "https://public.example/app/api/todos"
        },
        {
            name: "joins prefixes stripped by successive proxies",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Prefix": "/edge/, /app/"
            },
            expected: "https://public.example/edge/app/api/todos"
        },
        {
            name: "does not duplicate a prefix already present in the request",
            url: "http://internal:8080/app/api/todos",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Prefix": "/app"
            },
            expected: "https://public.example/app/api/todos"
        },
        {
            name: "checks prefix boundaries rather than matching a partial segment",
            url: "http://internal:8080/application/todos",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Prefix": "/app"
            },
            expected: "https://public.example/app/application/todos"
        },
        {
            name: "preserves encoded paths when adding a prefix",
            url: "http://internal:8080/api/a%2Fb?filter=active",
            headers: {
                "X-Forwarded-Proto": "https",
                "X-Forwarded-Host": "public.example",
                "X-Forwarded-Prefix": "/app"
            },
            expected: "https://public.example/app/api/a%2Fb"
        },
        {
            name: "supports X-Forwarded-Protocol",
            headers: { "X-Forwarded-Protocol": "https:", "X-Forwarded-Host": "public.example" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "supports X-Url-Scheme",
            headers: { "X-Url-Scheme": "HTTPS", "X-Forwarded-Host": "public.example" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "supports X-Forwarded-Ssl",
            headers: { "X-Forwarded-Ssl": "on", "X-Forwarded-Host": "public.example" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "supports Front-End-Https",
            headers: { "Front-End-Https": "on", "X-Forwarded-Host": "public.example" },
            expected: "https://public.example/api/todos"
        },
        {
            name: "ignores unusable proxy hints",
            headers: {
                "X-Forwarded-Proto": "invalid",
                "X-Forwarded-Host": "bad host",
                "X-Forwarded-Port": "99999",
                "X-Original-URL": "javascript:alert(1)"
            },
            expected: "http://internal:8080/api/todos"
        }
    ];

    for (const header of ["X-Original-URL", "X-Original-URI", "X-Rewrite-URL", "X-Forwarded-Uri"]) {
        cases.push(
            {
                name: `${header} restores a path, preserving commas and excluding query/fragment`,
                headers: {
                    [header]: "/app/api/a,b?filter=active#fragment",
                    "X-Forwarded-Proto": "https",
                    "X-Forwarded-Host": "public.example",
                    "X-Forwarded-Prefix": "/app"
                },
                expected: "https://public.example/app/api/a,b"
            },
            {
                name: `${header} restores a complete original URL`,
                headers: {
                    [header]: "https://original.example:8443/app/api/todos?filter=active",
                    "X-Forwarded-Host": "intermediate.example",
                    "X-Forwarded-Prefix": "/app"
                },
                expected: "https://original.example:8443/app/api/todos"
            }
        );
    }

    for (const fixture of cases) {
        await t.test(fixture.name, () => {
            const url = new URL(fixture.url ?? "http://internal:8080/api/todos?filter=active");
            const headers = { Authorization: "DPoP token", DPoP: "proof", ...fixture.headers };
            const nodeRequest = {
                method: "GET",
                url: url.pathname + url.search,
                socket: {},
                headers: {
                    host: url.host,
                    ...Object.fromEntries(
                        Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])
                    )
                }
            };
            const requests = [
                new Request(url, { headers }),
                { raw: new Request(url, { headers }) },
                nodeRequest,
                { raw: nodeRequest },
                {
                    type: "unified" as const,
                    method: "GET",
                    pseudoHeaders: {
                        ":scheme": url.protocol.slice(0, -1),
                        ":authority": url.host,
                        ":path": url.pathname + url.search
                    },
                    headers
                }
            ];
            for (const request of requests) {
                const trusted = extractRequestAuthContext({ request, trustProxy: true });
                assert(trusted?.isWellFormed && trusted.accessTokenAndMetadata.scheme === "DPoP");
                assert.equal(trusted.accessTokenAndMetadata.expectedHtu, fixture.expected);
                assert.equal(trusted.accessTokenAndMetadata.expectedHtm, "GET");
                assert.strictEqual(extractRequestAuthContext({ request, trustProxy: true }), trusted);

                const untrusted = extractRequestAuthContext({ request, trustProxy: false });
                assert(untrusted?.isWellFormed && untrusted.accessTokenAndMetadata.scheme === "DPoP");
                assert.equal(
                    untrusted.accessTokenAndMetadata.expectedHtu,
                    `${url.origin}${url.pathname}`
                );
                assert.notStrictEqual(trusted, untrusted);
            }
        });
    }
});
