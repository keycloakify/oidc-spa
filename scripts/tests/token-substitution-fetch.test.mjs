import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
    stdin: {
        // Expose the fetch patch for these tests without changing the production API.
        contents:
            readFileSync(
                new URL("../../src/core/earlyInit_tokenSubstitution.ts", import.meta.url),
                "utf8"
            ) + "\nexport { patchFetchApiToSubstituteTokenPlaceholder, getTokensPlaceholders };",
        resolveDir: fileURLToPath(new URL("../../src/core", import.meta.url)),
        loader: "ts"
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: [
        {
            name: "token-substitution-fixture",
            setup(build) {
                build.onResolve({ filter: /earlyInit_prModuleCreateOidc$/ }, () => ({
                    path: "core",
                    namespace: "fixture"
                }));
                build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
                    contents: "export const prModuleCreateOidc = new Promise(() => {});"
                }));
            }
        }
    ]
});

function load({ actualFetch, trustedExternalResourceServers = [], origin = "https://app.test" } = {}) {
    const calls = [];
    let blobReads = 0;
    let duplexReads = 0;
    class ObservedRequest extends Request {
        blob() {
            blobReads++;
            return super.blob();
        }
        get duplex() {
            duplexReads++;
            return super.duplex;
        }
    }
    const record = (input, init) => {
        const request = new Request(input, init);
        calls.push({ input, init, request });
        return Promise.resolve(new Response(null, { status: 204 }));
    };
    const location = new URL(origin);
    const window = { location, document: {}, fetch: actualFetch ?? record, fetchLater: record };
    const module = { exports: {} };
    runInNewContext(outputFiles[0].text, {
        module,
        require: createRequire(import.meta.url),
        console,
        window,
        document: window.document,
        location,
        URL,
        URLSearchParams,
        Request: ObservedRequest,
        Headers,
        Blob,
        File,
        FormData,
        ReadableStream,
        setTimeout
    });
    module.exports.patchFetchApiToSubstituteTokenPlaceholder({ trustedExternalResourceServers });
    const tokens = {
        accessToken: "real-access-token-value",
        idToken: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.c2lnbmF0dXJl"
    };
    const placeholders = module.exports.getTokensPlaceholders({ configId: "test", tokens });
    return {
        fetch: window.fetch,
        fetchLater: window.fetchLater,
        request: (input, init) => new ObservedRequest(input, init),
        calls,
        tokens,
        placeholders,
        get blobReads() {
            return blobReads;
        },
        get duplexReads() {
            return duplexReads;
        }
    };
}

const bytes = new Uint8Array([0, 255, 17, 128, 42]);
const binaryBodies = {
    Blob: () => new Blob([bytes], { type: "application/octet-stream" }),
    File: () => new File([bytes], "upload.bin", { type: "application/octet-stream" }),
    ArrayBuffer: () => bytes.slice().buffer
};

for (const [kind, makeBody] of Object.entries(binaryBodies)) {
    for (const prebuilt of [false, true]) {
        test(`${kind}, prebuilt=${prebuilt}: preserve bytes and keepalive without reading into a Blob`, async () => {
            const f = load();
            const init = {
                method: "POST",
                body: makeBody(),
                keepalive: true,
                headers: { Authorization: `Bearer ${f.placeholders.accessToken}` }
            };
            if (prebuilt) await f.fetch(f.request("https://app.test/upload", init));
            else await f.fetch("https://app.test/upload", init);
            const { input, init: forwarded, request } = f.calls[0];
            assert(input instanceof Request);
            assert.equal(forwarded.body, undefined);
            assert.equal(request.keepalive, true);
            assert.equal(request.headers.get("authorization"), `Bearer ${f.tokens.accessToken}`);
            assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
            assert.equal(f.blobReads, 0);
            assert.equal(f.duplexReads, 0);
        });
    }
}

test("Request + init honors headers, method, body, credentials and abort signal overrides", async () => {
    const f = load();
    const controller = new AbortController();
    const source = f.request("https://app.test/upload", { method: "POST", body: "original" });
    await f.fetch(source, {
        method: "PUT",
        headers: { Authorization: `Bearer ${f.placeholders.accessToken}` },
        body: new Blob([bytes]),
        keepalive: true,
        credentials: "include",
        signal: controller.signal
    });
    const { request } = f.calls[0];
    assert.equal(request.method, "PUT");
    assert.equal(request.credentials, "include");
    assert.equal(request.keepalive, true);
    assert.equal(request.headers.get("authorization"), `Bearer ${f.tokens.accessToken}`);
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
    controller.abort();
    assert.equal(request.signal.aborted, true);
});

test("an empty init body overrides an existing Request body", async () => {
    const f = load();
    await f.fetch(f.request("https://app.test/upload", { method: "POST", body: "original" }), {
        body: ""
    });
    assert.equal(await f.calls[0].request.text(), "");
});

for (const [kind, makeBody] of Object.entries(binaryBodies)) {
    test(`a URL rewrite reuses the caller's original ${kind}`, async () => {
        const f = load();
        const body = makeBody();
        await f.fetch(`https://app.test/upload?token=${f.placeholders.accessToken}`, {
            method: "POST",
            body,
            keepalive: true
        });
        const { init, request } = f.calls[0];
        assert.equal(new URL(request.url).searchParams.get("token"), f.tokens.accessToken);
        assert.equal(init.body, body);
        assert.equal(f.blobReads, 0);
        assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
    });
}

test("a URL rewrite buffers a prebuilt Request only when the original body is unavailable", async () => {
    const f = load();
    await f.fetch(
        f.request(`https://app.test/upload?token=${f.placeholders.accessToken}`, {
            method: "POST",
            body: new Blob([bytes]),
            keepalive: true
        })
    );
    assert.equal(f.blobReads, 1);
    assert(f.calls[0].init.body instanceof Blob);
    assert.equal(f.calls[0].request.keepalive, true);
    assert.deepEqual(new Uint8Array(await f.calls[0].request.arrayBuffer()), bytes);
});

for (const rewriteUrl of [false, true]) {
    for (const substituteField of [false, true]) {
        for (const prebuilt of [false, true]) {
            test(`multipart: URL rewrite=${rewriteUrl}, field substitution=${substituteField}, prebuilt=${prebuilt}`, async () => {
                const f = load();
                const form = new FormData();
                form.set("token", substituteField ? f.placeholders.accessToken : "ordinary text");
                form.set("file", new File([bytes], "upload.bin"));
                const url = `https://app.test/upload${
                    rewriteUrl ? `?token=${f.placeholders.accessToken}` : ""
                }`;
                const init = { method: "POST", body: form, keepalive: true };
                if (prebuilt) await f.fetch(f.request(url, init));
                else await f.fetch(url, init);
                const { request } = f.calls[0];
                const parsed = await request.formData();
                // Prebuilt multipart fields are intentionally not inspected by this patch.
                assert.equal(
                    parsed.get("token"),
                    substituteField
                        ? prebuilt
                            ? f.placeholders.accessToken
                            : f.tokens.accessToken
                        : "ordinary text"
                );
                assert.equal(parsed.get("file").name, "upload.bin");
                assert.deepEqual(new Uint8Array(await parsed.get("file").arrayBuffer()), bytes);
            });
        }
    }
}

for (const kind of ["string", "JSON Blob", "prebuilt JSON", "URLSearchParams"]) {
    test(`substitutes body tokens in ${kind}`, async () => {
        const f = load();
        const json = JSON.stringify({ token: f.placeholders.accessToken });
        const init = {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: kind === "JSON Blob" ? new Blob([json]) : json
        };
        if (kind === "URLSearchParams") {
            init.headers = {};
            init.body = new URLSearchParams({ token: f.placeholders.accessToken });
        }
        if (kind === "prebuilt JSON") await f.fetch(f.request("https://app.test/api", init));
        else await f.fetch("https://app.test/api", init);
        const text = await f.calls[0].request.text();
        assert(text.includes(f.tokens.accessToken));
        assert(!text.includes(f.placeholders.accessToken));
    });
}

for (const prebuilt of [false, true]) {
    test(`unchanged JSON preserves the native body, prebuilt=${prebuilt}`, async () => {
        const f = load();
        const init = {
            method: "POST",
            body: new Blob(['{"message":"ordinary text"}'], { type: "application/json" }),
            keepalive: true
        };
        if (prebuilt) await f.fetch(f.request("https://app.test/api", init));
        else await f.fetch("https://app.test/api", init);
        assert.equal(f.calls[0].init.body, undefined);
        assert.equal(await f.calls[0].request.text(), '{"message":"ordinary text"}');
    });
}

for (const prebuilt of [false, true]) {
    for (const rewriteUrl of [false, true]) {
        test(`explicit stream: prebuilt=${prebuilt}, URL rewrite=${rewriteUrl}`, async () => {
            const f = load();
            const stream = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                }
            });
            const url = `https://app.test/upload${
                rewriteUrl ? `?token=${f.placeholders.accessToken}` : ""
            }`;
            const init = { method: "POST", body: stream, duplex: "half" };
            if (prebuilt) await f.fetch(f.request(url, init));
            else await f.fetch(url, init);
            assert.deepEqual(new Uint8Array(await f.calls[0].request.arrayBuffer()), bytes);
            assert.equal(f.blobReads, prebuilt && rewriteUrl ? 1 : 0);
        });
    }
}

for (const tokenLocation of ["URL", "header", "body"]) {
    test(`blocks token substitution to an unauthorized host from the ${tokenLocation}`, async () => {
        const f = load();
        const url = `https://untrusted.test/api${
            tokenLocation === "URL" ? `?token=${f.placeholders.accessToken}` : ""
        }`;
        const init = { method: "POST", body: new Blob([bytes]) };
        if (tokenLocation === "header") {
            init.headers = { Authorization: `Bearer ${f.placeholders.accessToken}` };
        }
        if (tokenLocation === "body") init.body = f.placeholders.accessToken;
        await assert.rejects(f.fetch(url, init), /Blocked authed request/);
        assert.equal(f.calls.length, 0);
        assert.equal(f.blobReads, 0);
    });
}

test("trusts the app hostname regardless of port", async () => {
    const f = load({ origin: "https://app.test:8443" });
    const headers = { Authorization: `Bearer ${f.placeholders.accessToken}` };

    await f.fetch("https://app.test:8443/api", { headers });
    await f.fetch("https://app.test:9443/api", { headers });
    await assert.rejects(f.fetch("https://other.test:8443/api", { headers }), /Blocked authed request/);

    assert.equal(f.calls.length, 2);
    for (const { request } of f.calls) {
        assert.equal(request.headers.get("authorization"), `Bearer ${f.tokens.accessToken}`);
    }
});

for (const origin of [
    "http://localhost:3000",
    "http://app.localhost:3000",
    "https://a.b.localhost",
    "http://127.0.0.1:3000",
    "http://[::]:3000"
]) {
    test(`allows a separate development API from ${origin}`, async () => {
        const f = load({ origin });
        await f.fetch("https://api.test/todos", {
            headers: { Authorization: `Bearer ${f.placeholders.accessToken}` }
        });
        assert.equal(f.calls[0].request.headers.get("authorization"), `Bearer ${f.tokens.accessToken}`);
    });
}

for (const origin of [
    "https://localhost.example.com",
    "https://notlocalhost",
    "https://127.0.0.1.example.com"
]) {
    test(`keeps hostname checks enabled on ${origin}`, async () => {
        const f = load({ origin });
        await assert.rejects(
            f.fetch("https://untrusted.test/api", {
                headers: { Authorization: `Bearer ${f.placeholders.accessToken}` }
            }),
            /Blocked authed request/
        );
        assert.equal(f.calls.length, 0);
    });
}

test("allows explicitly trusted resource servers and continues blocking hashed JS assets", async () => {
    const f = load({ trustedExternalResourceServers: ["trusted.test"] });
    await f.fetch("https://trusted.test/api", {
        headers: { Authorization: `Bearer ${f.placeholders.accessToken}` }
    });
    assert.equal(f.calls[0].request.headers.get("authorization"), `Bearer ${f.tokens.accessToken}`);
    await assert.rejects(f.fetch("https://app.test/assets/index-abcdefgh.js"), /Blocked request/);
    assert.equal(f.calls.length, 1);
});

test("fetchLater preserves its activation delay and native upload body", async () => {
    const f = load();
    await f.fetchLater("https://app.test/api", {
        method: "POST",
        body: new Blob([bytes]),
        activateAfter: 5000,
        keepalive: true
    });
    assert.equal(f.calls[0].init.activateAfter, 5000);
    assert.equal(f.calls[0].init.body, undefined);
    assert.equal(f.blobReads, 0);
    assert.deepEqual(new Uint8Array(await f.calls[0].request.arrayBuffer()), bytes);
});

test("native fetch can replay Blob uploads across a 307 redirect with their known length", async () => {
    const uploads = [];
    const server = createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        uploads.push({ path: req.url, body: Buffer.concat(chunks), headers: req.headers });
        if (req.url === "/redirect") {
            res.writeHead(307, { location: "/upload" });
        } else {
            res.writeHead(204);
        }
        res.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        const f = load({ actualFetch: fetch });
        const url = `http://127.0.0.1:${server.address().port}/redirect`;
        for (const prebuilt of [false, true]) {
            const init = { method: "POST", body: new Blob([bytes]), keepalive: true };
            const response = await (prebuilt ? f.fetch(f.request(url, init)) : f.fetch(url, init));
            assert.equal(response.status, 204);
        }
        assert.equal(uploads.length, 4);
        for (const upload of uploads) {
            assert.equal(upload.headers["content-length"], String(bytes.length));
            assert.deepEqual(upload.body, Buffer.from(bytes));
        }
        assert.equal(f.blobReads, 0);
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
});
