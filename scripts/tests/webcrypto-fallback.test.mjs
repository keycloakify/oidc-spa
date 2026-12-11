import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build, transform } from "esbuild";

const sources = {};

for (const format of ["esm", "cjs"]) {
    const { outputFiles, metafile } = await build({
        stdin: {
            contents: `
                export * from "./src/tools/loadWebCryptoFallback";
                export { generateES256DPoPProof } from "./src/tools/generateES256DPoPProof";
                export { OidcClient, InMemoryWebStorage, WebStorageStateStore } from "oidc-client-ts";
            `,
            resolveDir: fileURLToPath(new URL("../../", import.meta.url))
        },
        bundle: true,
        platform: "browser",
        format,
        write: false,
        metafile: true
    });

    assert(Object.values(metafile.outputs).every(output => output.imports.length === 0));
    sources[format] =
        format === "esm"
            ? (await transform(outputFiles[0].text, { format: "cjs" })).code
            : outputFiles[0].text;
}

function load(format, { native = false } = {}) {
    const crypto = native ? webcrypto : { getRandomValues: array => webcrypto.getRandomValues(array) };
    const module = { exports: {} };
    const globals = {
        module,
        crypto,
        console,
        URL,
        URLSearchParams,
        TextEncoder,
        btoa,
        atob,
        DOMException
    };
    globals.window = globals;
    runInNewContext(sources[format], globals);
    return { ...module.exports, crypto };
}

const encode = value => new TextEncoder().encode(value);
const hash = value => createHash("sha256").update(value).digest("base64url");
const algorithm = { name: "ECDSA", namedCurve: "P-256" };
const signingAlgorithm = { name: "ECDSA", hash: "SHA-256" };

test("the compatibility wrapper and crypto primitives stay in the lazy chunk", async () => {
    const { metafile } = await build({
        absWorkingDir: fileURLToPath(new URL("../../", import.meta.url)),
        entryPoints: ["src/tools/loadWebCryptoFallback.ts"],
        bundle: true,
        platform: "browser",
        format: "esm",
        splitting: true,
        outdir: "out",
        write: false,
        metafile: true
    });
    const entry = Object.values(metafile.outputs).find(
        output => output.entryPoint === "src/tools/loadWebCryptoFallback.ts"
    );
    assert.deepEqual(Object.keys(entry.inputs), ["src/tools/loadWebCryptoFallback.ts"]);
    assert.equal(entry.imports.length, 1);
    assert.equal(entry.imports[0].kind, "dynamic-import");
    const lazyChunk = metafile.outputs[entry.imports[0].path];
    assert(Object.hasOwn(lazyChunk.inputs, "src/vendor/frontend/crypto.ts"));
    assert(Object.keys(lazyChunk.inputs).some(path => path.includes("node_modules/@noble/")));
});

for (const format of ["esm", "cjs"]) {
    test(`${format}: native crypto is left untouched`, async () => {
        const api = load(format, { native: true });
        const subtle = api.crypto.subtle;
        const randomUUID = api.crypto.randomUUID;
        await api.loadWebCryptoFallback();
        assert.equal(api.crypto, webcrypto);
        assert.equal(api.crypto.subtle, subtle);
        assert.equal(api.crypto.randomUUID, randomUUID);
        assert.equal(api.hasLoadedWebCryptoFallback(), false);
    });

    test(`${format}: concurrent calls share installation and preserve getRandomValues`, async () => {
        const api = load(format);
        const getRandomValues = api.crypto.getRandomValues;
        assert.equal(api.hasLoadedWebCryptoFallback(), false);
        const first = api.loadWebCryptoFallback();
        assert.equal(api.loadWebCryptoFallback(), first);
        await first;
        assert.equal(api.loadWebCryptoFallback(), first);
        assert.equal(api.hasLoadedWebCryptoFallback(), true);
        assert.equal(api.crypto.getRandomValues, getRandomValues);
        assert.match(
            api.crypto.randomUUID(),
            /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
        );
        assert.notEqual(api.crypto.randomUUID(), api.crypto.randomUUID());
    });

    test(`${format}: SHA-256 matches the PKCE reference vector and respects view offsets`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        const result = await api.crypto.subtle.digest("sha-256", encode(verifier));
        assert.equal(
            Buffer.from(result).toString("base64url"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        const bytes = encode("__message__");
        for (const data of [
            bytes.subarray(2, 9),
            new DataView(bytes.buffer, 2, 7),
            encode("message").buffer
        ]) {
            assert.equal(
                Buffer.from(await api.crypto.subtle.digest({ name: "SHA-256" }, data)).toString(
                    "base64url"
                ),
                hash("message")
            );
        }
    });

    test(`${format}: non-extractable P-256 keys produce signatures verified by native WebCrypto`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const keys = await api.crypto.subtle.generateKey(algorithm, false, ["sign", "verify"]);
        assert.equal(keys.privateKey.extractable, false);
        assert.equal(keys.publicKey.extractable, true);
        await assert.rejects(api.crypto.subtle.exportKey("jwk", keys.privateKey), {
            name: "InvalidAccessError"
        });
        const jwk = await api.crypto.subtle.exportKey("jwk", keys.publicKey);
        assert.equal(jwk.d, undefined);
        assert.equal(Buffer.from(jwk.x, "base64url").length, 32);
        assert.equal(Buffer.from(jwk.y, "base64url").length, 32);
        const nativeKey = await webcrypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
        const bytes = encode("__message__");
        const signature = await api.crypto.subtle.sign(
            signingAlgorithm,
            keys.privateKey,
            bytes.subarray(2, 9)
        );
        assert.equal(signature.byteLength, 64);
        assert(await webcrypto.subtle.verify(signingAlgorithm, nativeKey, signature, encode("message")));
        assert.equal(
            await webcrypto.subtle.verify(signingAlgorithm, nativeKey, signature, encode("changed")),
            false
        );
    });

    test(`${format}: extractable private JWKs interoperate with native WebCrypto`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const { privateKey, publicKey } = await api.crypto.subtle.generateKey(algorithm, true, [
            "sign",
            "verify"
        ]);
        const jwk = await api.crypto.subtle.exportKey("jwk", privateKey);
        const nativePrivate = await webcrypto.subtle.importKey("jwk", jwk, algorithm, false, ["sign"]);
        const nativePublic = await webcrypto.subtle.importKey(
            "jwk",
            await api.crypto.subtle.exportKey("jwk", publicKey),
            algorithm,
            false,
            ["verify"]
        );
        const signature = await webcrypto.subtle.sign(signingAlgorithm, nativePrivate, encode("test"));
        assert(await webcrypto.subtle.verify(signingAlgorithm, nativePublic, signature, encode("test")));
    });

    test(`${format}: the real OIDC client creates PKCE requests and DPoP keys`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const client = new api.OidcClient({
            authority: "https://idp.test",
            client_id: "public-client",
            redirect_uri: "http://app.test/",
            response_type: "code",
            scope: "openid",
            stateUrlParamValue: "fixture-state".padEnd(32, "x"),
            metadata: {
                issuer: "https://idp.test",
                authorization_endpoint: "https://idp.test/authorize",
                token_endpoint: "https://idp.test/token"
            },
            stateStore: new api.WebStorageStateStore({ store: new api.InMemoryWebStorage() })
        });
        const request = await client.createSigninRequest({ transformUrl: url => url });
        const params = new URL(request.url).searchParams;
        assert.equal(params.get("code_challenge_method"), "S256");
        assert.equal(params.get("code_challenge"), hash(request.state.code_verifier));
        let state;
        await client.getDpopProof({
            getAllKeys: async () => [],
            set: async (_key, value) => {
                state = value;
            }
        });
        assert.equal(state.keys.privateKey.extractable, false);
        const jwk = await api.crypto.subtle.exportKey("jwk", state.keys.publicKey);
        await webcrypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
    });

    test(`${format}: SDK DPoP proofs have valid signatures, claims and UUIDs`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const keyPair = await api.crypto.subtle.generateKey(algorithm, false, ["sign", "verify"]);
        const proof = await api.generateES256DPoPProof({
            keyPair,
            url: "http://api.test/todos?filter=done#section",
            accessToken: "access-token",
            httpMethod: "POST",
            nonce: "server-nonce",
            getServerDateNow: () => 1700000000000
        });
        const [headerPart, payloadPart, signature] = proof.split(".");
        const header = JSON.parse(Buffer.from(headerPart, "base64url"));
        const payload = JSON.parse(Buffer.from(payloadPart, "base64url"));
        assert.equal(header.alg, "ES256");
        assert.equal(header.typ, "dpop+jwt");
        assert.equal(payload.htu, "http://api.test/todos");
        assert.equal(payload.htm, "POST");
        assert.equal(payload.nonce, "server-nonce");
        assert.equal(payload.iat, 1700000000);
        assert.equal(payload.ath, hash("access-token"));
        assert.match(payload.jti, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
        const key = await webcrypto.subtle.importKey("jwk", header.jwk, algorithm, false, ["verify"]);
        assert(
            await webcrypto.subtle.verify(
                signingAlgorithm,
                key,
                Buffer.from(signature, "base64url"),
                encode(`${headerPart}.${payloadPart}`)
            )
        );
    });

    test(`${format}: unsupported operations and invalid keys reject instead of using another algorithm`, async () => {
        const api = load(format);
        await api.loadWebCryptoFallback();
        const { publicKey, privateKey } = await api.crypto.subtle.generateKey(algorithm, false, [
            "sign",
            "verify"
        ]);
        await assert.rejects(api.crypto.subtle.digest("SHA-512", encode("test")), {
            name: "NotSupportedError"
        });
        await assert.rejects(
            api.crypto.subtle.generateKey({ ...algorithm, namedCurve: "P-384" }, false, ["sign"]),
            { name: "NotSupportedError" }
        );
        await assert.rejects(api.crypto.subtle.generateKey(algorithm, false, ["encrypt"]), {
            name: "SyntaxError"
        });
        await assert.rejects(api.crypto.subtle.generateKey(algorithm, false, []), {
            name: "SyntaxError"
        });
        await assert.rejects(api.crypto.subtle.sign(signingAlgorithm, publicKey, encode("test")), {
            name: "InvalidAccessError"
        });
        await assert.rejects(
            api.crypto.subtle.sign({ name: "ECDSA", hash: "SHA-512" }, privateKey, encode("test")),
            { name: "NotSupportedError" }
        );
        await assert.rejects(api.crypto.subtle.exportKey("raw", publicKey), {
            name: "NotSupportedError"
        });
        await assert.rejects(api.crypto.subtle.exportKey("jwk", { ...publicKey }), {
            name: "InvalidAccessError"
        });
    });
}
