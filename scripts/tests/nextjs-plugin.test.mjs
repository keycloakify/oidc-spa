import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build } from "esbuild";
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unwatchFile } from "node:fs";

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require("next/server.js");

async function load(contents, { stubs = {}, globals = {} } = {}) {
    const { outputFiles } = await build({
        stdin: { contents, resolveDir: fileURLToPath(new URL("../../", import.meta.url)) },
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["next/*"],
        plugins: [
            {
                name: "nextjs-fixture",
                setup(build) {
                    build.onResolve({ filter: /.*/ }, ({ path }) =>
                        Object.hasOwn(stubs, path) ? { path, namespace: "fixture" } : undefined
                    );
                    // Published sideEffects metadata covers the compiled bootstrap, not this source fixture.
                    build.onResolve({ filter: /^\.\/src\/nextjs-plugin\/client$/ }, () => ({
                        path: fileURLToPath(
                            new URL("../../src/nextjs-plugin/client.ts", import.meta.url)
                        ),
                        sideEffects: true
                    }));
                    build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
                        contents: stubs[path]
                    }));
                }
            }
        ]
    });
    const module = { exports: {} };
    runInNewContext(outputFiles[0].text, {
        module,
        require,
        URL,
        Request,
        console,
        process,
        ...globals
    });
    return module.exports;
}

const { withOidcSpa } = await load('export { withOidcSpa } from "./src/nextjs-plugin";', {
    stubs: { "./generateProxy": "export async function generateProxy() {}" }
});
const { generateProxy } = await load(
    'export { generateProxy } from "./src/nextjs-plugin/generateProxy";'
);
const loadProxy = (
    fetch = () => assert.fail("Unexpected forwarded request"),
    { basePath = "", redirectUriPath = "/" } = {}
) =>
    load('export * from "./src/nextjs-plugin/proxy";', {
        globals: {
            Headers,
            fetch,
            process: {
                env: {
                    OIDC_SPA_NEXTJS_BASE_URL: `${basePath}/`,
                    OIDC_SPA_NEXTJS_REDIRECT_URI_PATH: redirectUriPath
                }
            }
        }
    });
const state = "b2lkYy1zcGEu".padEnd(32, "a");
const cookie = destination =>
    `oidc_rte_${state}=${Math.floor(Date.now() / 1000)}%_${encodeURIComponent(destination)}`;
async function forwardedUrl(request, options = {}) {
    const { proxy } = await loadProxy(
        async url => new Response(null, { headers: { "x-target": url.href } }),
        { basePath: request.nextUrl.basePath, ...options }
    );
    return (await proxy(request)).headers.get("x-target");
}

function request(path, { destination, basePath = "", method = "GET", extraCookie = "" } = {}) {
    return new NextRequest(`https://app.test${path}`, {
        method,
        nextConfig: { basePath },
        headers: {
            cookie: [extraCookie, destination === undefined ? "" : cookie(destination)]
                .filter(Boolean)
                .join("; ")
        }
    });
}

test("plugin preserves Next config and injects initialization ahead of other instrumentation", async () => {
    const rewrites = async () => [];
    const config = await withOidcSpa(
        {
            basePath: "/app",
            env: { CUSTOM: "kept" },
            rewrites,
            instrumentationClientInject: ["analytics/client"]
        },
        {
            DPoP: { enabled: true, mode: "enforced" },
            browserRuntimeFreeze: { enabled: true, excludes: ["Array", "Object"] },
            tokenSubstitution: { enabled: true, trustedExternalResourceServers: ["https://api.test"] }
        }
    )("phase-production-build", { defaultConfig: {} });
    assert.equal(config.rewrites, rewrites);
    assert.equal(config.env.CUSTOM, "kept");
    assert.equal(config.env.OIDC_SPA_NEXTJS_BASE_URL, "/app/");
    assert.equal(config.skipTrailingSlashRedirect, true);
    assert.deepEqual(Array.from(config.instrumentationClientInject), [
        "oidc-spa/nextjs-plugin/client",
        "analytics/client"
    ]);
    assert.deepEqual(JSON.parse(config.env.OIDC_SPA_NEXTJS_BROWSER_RUNTIME_FREEZE), {
        excludes: ["Array", "Object"]
    });
    assert.deepEqual(JSON.parse(config.env.OIDC_SPA_NEXTJS_DPOP), { mode: "enforced" });
});

test("injected client calls earlyInit synchronously with configured defenses and base path", async () => {
    for (const options of [
        {},
        {
            DPoP: { enabled: true, mode: "auto" },
            browserRuntimeFreeze: { enabled: true },
            tokenSubstitution: { enabled: true }
        }
    ]) {
        const calls = [];
        await load('import "./src/nextjs-plugin/client";', {
            globals: {
                process: {
                    env: (
                        await withOidcSpa({ basePath: "/app" }, options)("phase-production-build", {
                            defaultConfig: {}
                        })
                    ).env
                },
                record: (...args) => calls.push(args)
            },
            stubs: {
                "../entrypoint": `
                    export function oidcEarlyInit(params) {
                        record("earlyInit", params);
                        return { shouldLoadApp: true };
                    }

                `,
                "../DPoP":
                    'export function DPoP(params) { record("DPoP", params); return { enableDPoP() {} }; }',
                "../browser-runtime-freeze":
                    'export function browserRuntimeFreeze(params) { record("freeze", params); return { enableBrowserRuntimeFreeze() {} }; }',
                "../token-substitution":
                    'export function tokenSubstitution(params) { record("substitution", params); return { enableTokenSubstitution() {} }; }'
            }
        });
        const [name, params] = calls.at(-1);
        assert.equal(name, "earlyInit");
        assert.equal(params.BASE_URL, "/app/");
        assert.equal(Object.keys(params.securityDefenses).length, options.DPoP ? 3 : 0);
        assert.equal(params.enableRoutingCookie, true);
        assert.equal(params.redirectUriPath, "/");
        assert.equal("ssr" in params, false);
        assert.equal(calls.length, options.DPoP ? 4 : 1);
    }
});

test("Next client instrumentation enables routing cookies regardless of callback handling", async () => {
    const { env } = await withOidcSpa()("phase-production-build", { defaultConfig: {} });
    for (const shouldLoadApp of [false, true]) {
        let received;
        await load('import "./src/nextjs-plugin/client";', {
            globals: {
                process: { env },
                shouldLoadApp,
                capture: params => {
                    received = params;
                }
            },
            stubs: {
                "./core/earlyInit":
                    "export function oidcEarlyInit(params) { capture(params); return { shouldLoadApp }; }"
            }
        });
        assert.equal(received.enableRoutingCookie, true);
    }
});

for (const [outcome, callbackPath] of ["code=auth-code", "error=login_required"].flatMap(outcome =>
    ["/", "/openid-callback/"].map(path => [outcome, path])
)) {
    test(`callback ${callbackPath} ${outcome} fetches the destination without changing the browser URL`, async () => {
        const req = request(`${callbackPath}?${outcome}&state=${state}`, {
            destination: "/account?tab=security#methods",
            extraCookie: "session=kept; deployment-protection=kept"
        });
        const fetched = new Response("<html>Destination</html>", {
            headers: {
                "content-type": "text/html",
                "x-custom": "kept",
                "cdn-cache-control": "public, max-age=600",
                "vercel-cdn-cache-control": "public, max-age=600"
            }
        });
        fetched.headers.append("set-cookie", "first=one; Path=/");
        fetched.headers.append("set-cookie", "second=two; Path=/");
        let calls = 0;
        const { proxy } = await loadProxy(
            async (url, options) => {
                calls++;
                assert.equal(url.href, "https://app.test/account?tab=security");
                assert.equal(options.cache, "no-store");
                assert.equal(options.redirect, "manual");
                assert.strictEqual(options.signal, req.signal);
                assert.equal(options.headers.get("cookie"), "session=kept; deployment-protection=kept");
                return fetched;
            },
            { redirectUriPath: callbackPath }
        );
        const response = await proxy(req);
        assert.equal(calls, 1);
        assert.strictEqual(response.body, fetched.body);
        assert.equal(await response.text(), "<html>Destination</html>");
        assert.equal(response.headers.get("x-middleware-rewrite"), null);
        assert.equal(response.headers.get("location"), null);
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        assert.equal(response.headers.get("cdn-cache-control"), "no-store");
        assert.equal(response.headers.get("vercel-cdn-cache-control"), "no-store");
        assert.equal(response.headers.get("x-custom"), "kept");
        assert.equal(response.cookies.get("first").value, "one");
        assert.equal(response.cookies.get("second").value, "two");
        assert.equal(new URL(req.url).searchParams.get("state"), state);
        assert(req.headers.get("cookie").includes(`oidc_rte_${state}=`));
    });
}

test("callback forwarding respects basePath and strips callback parameters when returning home", async () => {
    assert.equal(
        await forwardedUrl(
            request(`/app/?code=x&state=${state}`, {
                destination: "/app/todos?sort=name#list",
                basePath: "/app"
            })
        ),
        "https://app.test/app/todos?sort=name"
    );
    assert.equal(
        await forwardedUrl(request(`/?code=x&state=${state}`, { destination: "/" })),
        "https://app.test/"
    );
});

test("ordinary requests and invalid callback destinations are left alone", async () => {
    const { proxy } = await loadProxy();
    for (const req of [
        request("/", { destination: "/account" }),
        request("/?code=x&state=different", { destination: "/account" }),
        request(`/account?code=x&state=${state}`),
        request(`/?code=x&state=${state}`, { destination: "/account", method: "POST" }),
        request(`/app/?code=x&state=${state}`, { destination: "/other", basePath: "/app" }),
        request(`/?code=x&state=${state}`, { destination: "//other.test/account" }),
        request(`/?code=x&state=${state}`, { destination: "//[" }),
        request(`/?code=x&state=${state}`, { destination: "https://other.test/account" })
    ])
        assert.equal((await proxy(req)).headers.get("x-middleware-next"), "1");
});

test("malformed unrelated OIDC cookies do not break callback rendering", async () => {
    assert.equal(
        await forwardedUrl(
            request(`/?code=x&state=${state}`, {
                destination: "/account",
                extraCookie: "oidc_rte_invalid=123%_%ZZ"
            })
        ),
        "https://app.test/account"
    );
});

test("forwarded document headers do not carry connection, conditional or RSC state", async () => {
    const req = request(`/?code=x&state=${state}`, { destination: "/account?tab=profile" });
    for (const [name, value] of Object.entries({
        host: "app.test",
        connection: "x-connection-only",
        "x-connection-only": "private",
        "accept-encoding": "gzip",
        "if-none-match": "old-etag",
        "if-modified-since": "yesterday",
        range: "bytes=0-10",
        rsc: "1",
        "next-router-state-tree": "old-tree",
        "next-url": "/",
        "next-router-prefetch": "1",
        "accept-language": "fr",
        "x-app": "kept"
    }))
        req.headers.set(name, value);
    const { proxy } = await loadProxy(async (url, { headers }) => {
        for (const name of [
            "host",
            "connection",
            "x-connection-only",
            "accept-encoding",
            "if-none-match",
            "if-modified-since",
            "range",
            "rsc",
            "next-router-state-tree",
            "next-url",
            "next-router-prefetch"
        ])
            assert.equal(headers.get(name), null, name);
        assert.equal(headers.get("accept-language"), "fr");
        assert.equal(headers.get("x-app"), "kept");
        return new Response("decoded body", {
            headers: {
                "content-encoding": "gzip",
                "content-length": "123",
                connection: "x-connection-only",
                "x-connection-only": "private",
                "content-type": "text/html"
            }
        });
    });
    const response = await proxy(req);
    for (const name of ["content-encoding", "content-length", "connection", "x-connection-only"])
        assert.equal(response.headers.get(name), null, name);
    assert.equal(response.headers.get("content-type"), "text/html");
    assert.equal(await response.text(), "decoded body");
});

test("the internal request cannot reprocess the same callback, including a return to home", async () => {
    let calls = 0;
    const { proxy } = await loadProxy(async (url, { headers }) => {
        calls++;
        const forwarded = new NextRequest(url, { headers });
        const response = await proxy(forwarded);
        assert.equal(response.headers.get("x-middleware-next"), "1");
        return new Response("home");
    });
    await proxy(request(`/?code=x&state=${state}`, { destination: "/" }));
    assert.equal(calls, 1);
    await proxy(request(`/?code=x&state=${state}`));
    assert.equal(calls, 2);
});

test("destination redirects and error responses retain their status and headers", async () => {
    for (const status of [307, 404, 500]) {
        const { proxy } = await loadProxy(
            async () =>
                new Response("app response", {
                    status,
                    headers: { location: "other", "x-app": "kept" }
                })
        );
        const response = await proxy(
            request(`/?code=x&state=${state}`, { destination: "/account/settings" })
        );
        assert.equal(response.status, status);
        assert.equal(response.headers.get("location"), "https://app.test/account/other");
        assert.equal(response.headers.get("x-app"), "kept");
        assert.equal(await response.text(), "app response");
    }
});

test("request extraction restores Next Route Handler base paths without changing other request URLs", async () => {
    const { extractRequestAuthContext } = await load(
        'export { extractRequestAuthContext } from "./src/server/extractRequestAuthContext";',
        { globals: { process: { env: { __NEXT_ROUTER_BASEPATH: "/app" } } } }
    );
    const headers = { Authorization: "DPoP token", DPoP: "proof" };
    const cases = [
        [
            new NextRequest("http://internal.test/api/todos?filter=active", { headers }),
            "http://internal.test/app/api/todos"
        ],
        [
            new NextRequest("http://internal.test/app/api/todos", { headers }),
            "http://internal.test/app/app/api/todos"
        ],
        [
            new NextRequest("http://internal.test/app/api/todos?filter=active", {
                headers,
                nextConfig: { basePath: "/app" }
            }),
            "http://internal.test/app/api/todos"
        ],
        [
            new Request("http://internal.test/api/todos?filter=active", { headers }),
            "http://internal.test/api/todos"
        ],
        [
            { raw: new NextRequest("http://internal.test/api/todos", { headers }) },
            "http://internal.test/app/api/todos"
        ],
        [
            {
                url: "/api/todos",
                method: "GET",
                socket: {},
                headers: { host: "internal.test", authorization: "DPoP token", dpop: "proof" }
            },
            "http://internal.test/api/todos"
        ]
    ];
    for (const [request, expectedHtu] of cases) {
        const context = extractRequestAuthContext({ request, trustProxy: false });
        assert.equal(context.isWellFormed, true);
        assert.equal(context.accessTokenAndMetadata.expectedHtu, expectedHtu);
        assert.strictEqual(extractRequestAuthContext({ request, trustProxy: false }), context);
    }
});

test("Next base path restoration preserves proxy policy and metadata memoization", async () => {
    const { extractRequestAuthContext } = await load(
        'export { extractRequestAuthContext } from "./src/server/extractRequestAuthContext";',
        { globals: { process: { env: { __NEXT_ROUTER_BASEPATH: "/app" } } } }
    );
    const request = new NextRequest("http://internal.test/api/todos?filter=active", {
        headers: {
            Authorization: "DPoP token",
            DPoP: "proof",
            "X-Forwarded-Proto": "https",
            "X-Forwarded-Host": "public.test"
        }
    });
    const trusted = extractRequestAuthContext({ request, trustProxy: true });
    const untrusted = extractRequestAuthContext({ request, trustProxy: false });
    assert.equal(trusted.accessTokenAndMetadata.expectedHtu, "https://public.test/app/api/todos");
    assert.equal(untrusted.accessTokenAndMetadata.expectedHtu, "http://internal.test/app/api/todos");
    assert.strictEqual(extractRequestAuthContext({ request, trustProxy: true }), trusted);
    assert.notStrictEqual(trusted, untrusted);
    assert.equal(new URL(request.url).pathname, "/api/todos");
});

test("Next requests without a configured base path retain their URL", async () => {
    const { extractRequestAuthContext } = await load(
        'export { extractRequestAuthContext } from "./src/server/extractRequestAuthContext";',
        { globals: { process: { env: {} } } }
    );
    const request = new NextRequest("https://public.test/api/todos", {
        headers: { Authorization: "DPoP token", DPoP: "proof" }
    });
    const context = extractRequestAuthContext({ request, trustProxy: false });
    assert.equal(context.accessTokenAndMetadata.expectedHtu, "https://public.test/api/todos");
});

async function project(t, { src = false, typescript = true } = {}) {
    const root = await mkdtemp(join(tmpdir(), "oidc-spa-next-proxy-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, src ? "src/app" : "app"), { recursive: true });
    if (typescript) await writeFile(join(root, "tsconfig.json"), "{}");
    return root;
}

const generationParams = projectRoot => ({
    projectRoot,
    nextConfig: {},
    proxy: undefined,
    isDev: false
});

test("proxy generation writes an ignored literal config once and preserves existing ignore rules", async t => {
    const root = await project(t);
    await writeFile(join(root, ".gitignore"), "/node_modules\n");
    await writeFile(join(root, ".prettierignore"), "/build\n");
    await generateProxy(generationParams(root));
    const file = join(root, "proxy.ts");
    const before = await stat(file, { bigint: true });
    const source = await readFile(file, "utf8");
    assert(source.startsWith("// Generated by oidc-spa/nextjs-plugin."));
    assert(source.includes("/* eslint-disable */"));
    assert(source.includes("// @ts-nocheck"));
    assert(source.includes("// noinspection JSUnusedGlobalSymbols"));
    assert(source.includes("// @formatter:off"));
    assert(source.includes('withOidcSpa(nextConfig, { proxy: "./my-proxy.ts" })'));
    assert(source.includes('"source": "/"'));
    assert(source.includes('"key": "state"'));
    assert(source.includes('export { proxy } from "oidc-spa/nextjs-plugin/proxy"'));
    await generateProxy(generationParams(root));
    const after = await stat(file, { bigint: true });
    assert.equal(after.ino, before.ino);
    assert.equal(after.mtimeNs, before.mtimeNs);
    const ignore = await readFile(join(root, ".gitignore"), "utf8");
    assert(ignore.startsWith("/node_modules\n"));
    assert.equal(ignore.split("/proxy.ts").length - 1, 1);
    const prettierIgnore = await readFile(join(root, ".prettierignore"), "utf8");
    assert(prettierIgnore.startsWith("/build\n"));
    assert.equal(prettierIgnore.split("/proxy.ts").length - 1, 1);
});

test("proxy generation supports src projects and custom page extensions without requiring TypeScript", async t => {
    const root = await project(t, { src: true, typescript: false });
    await generateProxy({ ...generationParams(root), nextConfig: { pageExtensions: ["page.js"] } });
    assert((await readFile(join(root, "src/proxy.page.js"), "utf8")).includes("export const config"));
    assert((await readFile(join(root, ".gitignore"), "utf8")).includes("/src/proxy.page.js"));
});

for (const name of ["proxy.ts", "middleware.ts"]) {
    test(`proxy generation refuses to overwrite an existing ${name}`, async t => {
        const root = await project(t);
        const original = "export default function userProxy() {}\n";
        await writeFile(join(root, name), original);
        await assert.rejects(generateProxy(generationParams(root)), /Rename it.*proxy:/);
        assert.equal(await readFile(join(root, name), "utf8"), original);
    });
}

test("proxy generation preserves a custom proxy's config and compiles its original matchers", async t => {
    const root = await project(t);
    const original = `export default function custom() {}
        export const config = {
            matcher: [{ source: '/private/:path*', has: [{ type: 'header', key: 'x-allow', value: 'yes' }] }],
            regions: ['iad1']
        };`;
    await writeFile(join(root, "my-proxy.ts"), original);
    await generateProxy({
        ...generationParams(root),
        nextConfig: { basePath: "/app" },
        proxy: "./my-proxy.ts"
    });
    const source = await readFile(join(root, "proxy.ts"), "utf8");
    assert(source.includes('import * as userProxy from "./my-proxy"'));
    assert(source.includes("withOidcSpaProxy(userProxy,"));
    assert(source.includes('"source": "/private/:path*"'));
    assert(source.includes('"regexp":'));
    assert(source.includes('"iad1"'));
    assert.equal(await readFile(join(root, "my-proxy.ts"), "utf8"), original);
    await assert.rejects(
        generateProxy({ ...generationParams(root), proxy: "./proxy.ts" }),
        /separate module/
    );
});

test("custom proxy matcher edits regenerate the literal config during development", async t => {
    const root = await project(t);
    const userFile = join(root, "my-proxy.ts");
    const params = { ...generationParams(root), proxy: "./my-proxy.ts", isDev: true };
    t.after(() => unwatchFile(userFile));
    await writeFile(
        userFile,
        "export const config = { matcher: '/before' }; export default function proxy() {}"
    );
    await generateProxy(params);
    await writeFile(
        userFile,
        "export const config = { matcher: '/after' }; export default function proxy() {}"
    );
    for (let attempt = 0; attempt < 60; attempt++) {
        const source = await readFile(join(root, "proxy.ts"), "utf8");
        if (source.includes('"source": "/after"')) return;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail("custom matcher edit was not propagated");
});

test("plugin supports async configs and only generates proxies during development and builds", async () => {
    const phases = [];
    const generations = [];
    const { withOidcSpa } = await load('export { withOidcSpa } from "./src/nextjs-plugin";', {
        stubs: { "./generateProxy": "export async function generateProxy(params) { record(params); }" },
        globals: { record: params => generations.push(params) }
    });
    const wrapped = withOidcSpa(
        async phase => {
            phases.push(phase);
            return { basePath: "/app" };
        },
        { projectRoot: "/project" }
    );
    for (const phase of [
        "phase-production-server",
        "phase-development-server",
        "phase-production-build"
    ]) {
        const config = await wrapped(phase, { defaultConfig: {} });
        assert.equal(config.env.OIDC_SPA_NEXTJS_BASE_URL, "/app/");
    }
    assert.equal(phases.length, 3);
    assert.equal(generations.length, 2);
    assert.equal(generations[0].isDev, true);
    assert.equal(generations[1].isDev, false);
    assert.equal(generations[0].projectRoot, "/project");
});

test("custom proxy runs once on the forwarded destination and preserves normal Next responses", async () => {
    const req = request(`/app/?code=x&state=${state}`, {
        destination: "/app/private?tab=profile#details",
        basePath: "/app"
    });
    const pending = [];
    const event = { waitUntil: promise => pending.push(promise) };
    let calls = 0;
    const { withOidcSpaProxy } = await loadProxy(
        async (url, { headers }) => {
            const response = await wrapped(
                new NextRequest(url, { headers, nextConfig: { basePath: "/app" } }),
                event
            );
            assert.equal(response.headers.get("x-middleware-next"), "1");
            assert.equal(response.headers.get("x-middleware-request-x-user"), "alice");
            // Next applies continuation/request overrides and renders the destination.
            const responseHeaders = new Headers({ "x-custom": response.headers.get("x-custom") });
            for (const { name, value } of response.cookies.getAll())
                responseHeaders.append("set-cookie", `${name}=${value}; Path=/`);
            return new Response("rendered destination", { headers: responseHeaders });
        },
        { basePath: "/app" }
    );
    const wrapped = withOidcSpaProxy(async (request_user, event_user) => {
        calls++;
        assert.equal(request_user.url, "https://app.test/app/private?tab=profile");
        assert.equal(request_user.nextUrl.pathname, "/private");
        assert.equal(request_user.nextUrl.basePath, "/app");
        assert.strictEqual(event_user, event);
        event_user.waitUntil(Promise.resolve());
        const headers = new Headers(request_user.headers);
        headers.set("x-user", "alice");
        const response = NextResponse.next({ request: { headers } });
        response.headers.set("x-custom", "kept");
        response.cookies.set("first", "one");
        response.cookies.set("second", "two");
        return response;
    });
    const response = await wrapped(req, event);
    assert.equal(calls, 1);
    assert.equal(response.headers.get("x-middleware-rewrite"), null);
    assert.equal(response.headers.get("x-custom"), "kept");
    assert.equal(response.cookies.get("first").value, "one");
    assert.equal(response.cookies.get("second").value, "two");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(await response.text(), "rendered destination");
    assert.equal(pending.length, 1);
    await Promise.all(pending);
});

test("custom redirects, rewrites and terminal responses remain unchanged on ordinary requests", async () => {
    const { withOidcSpaProxy } = await loadProxy();
    const original = request("/ordinary");
    for (const response of [
        NextResponse.redirect("https://app.test/denied"),
        NextResponse.rewrite("https://app.test/localized"),
        new Response("Denied", { status: 403 }),
        NextResponse.next()
    ]) {
        const wrapped = withOidcSpaProxy({
            default: req => {
                assert.strictEqual(req, original);
                return response;
            }
        });
        assert.strictEqual(await wrapped(original, {}), response);
    }
});

test("custom matchers apply to the forwarded destination, including headers, queries and cookies", async () => {
    let calls = 0;
    const { withOidcSpaProxy } = await loadProxy(async (url, { headers }) => {
        const response = await wrapped(new NextRequest(url, { headers }), {});
        return new Response("destination", { headers: response.headers });
    });
    const wrapped = withOidcSpaProxy(() => {
        calls++;
    }, [
        {
            regexp: "^/private$",
            originalSource: "/private",
            has: [
                { type: "header", key: "x-allow", value: "yes" },
                { type: "query", key: "tab", value: "profile" }
            ],
            missing: [{ type: "cookie", key: "skip" }]
        }
    ]);
    const callback = request(`/?code=x&state=${state}`, { destination: "/private?tab=profile" });
    callback.headers.set("x-allow", "yes");
    await wrapped(callback, {});
    assert.equal(calls, 1);
    await wrapped(request(`/?code=x&state=${state}`, { destination: "/public" }), {});
    callback.headers.set("cookie", `${callback.headers.get("cookie")}; skip=yes`);
    await wrapped(new NextRequest(callback.url, { headers: callback.headers }), {});
    await wrapped(request("/private?tab=profile"), {});
    assert.equal(calls, 1);
});

for (const basePath of ["", "/app"]) {
    test(`dedicated callbacks restore the destination or render home after the routing cookie expires: ${
        basePath || "/"
    }`, async () => {
        const callbackPath = `${basePath}/openid-callback/`;
        const home = `https://app.test${basePath}/`;
        for (const outcome of ["code=x", "error=login_required"]) {
            const req = request(`${callbackPath}?${outcome}&state=${state}`, { basePath });
            assert.equal(await forwardedUrl(req, { redirectUriPath: "/openid-callback/" }), home);
            assert.equal(new URL(req.url).pathname, callbackPath);
            assert.equal(new URL(req.url).searchParams.get("state"), state);
            assert.equal(
                await forwardedUrl(
                    request(`${callbackPath}?${outcome}&state=${state}`, {
                        basePath,
                        destination: `${basePath}/pricing?plan=pro#details`
                    }),
                    { redirectUriPath: "/openid-callback/" }
                ),
                `https://app.test${basePath}/pricing?plan=pro`
            );
        }
        const { proxy } = await loadProxy(undefined, { basePath, redirectUriPath: "/openid-callback/" });
        for (const path of [
            `${basePath}/nested/openid-callback/?state=${state}&code=x`,
            `${basePath}/?state=${state}&code=x`
        ]) {
            assert.equal(
                (await proxy(request(path, { basePath }))).headers.get("x-middleware-next"),
                "1"
            );
        }
    });
}

test("a matching cookie without an oidc-spa state identifier does not trigger callback forwarding", async () => {
    const { proxy } = await loadProxy();
    for (const foreignState of ["foreign-state", `${state}x`, "b2lkYy1zcGEu"]) {
        for (const path of ["/", "/openid-callback/"]) {
            const req = request(`${path}?state=${foreignState}&code=x`);
            req.headers.set("cookie", cookie("/account").replace(state, foreignState));
            assert.equal((await proxy(req)).headers.get("x-middleware-next"), "1");
        }
    }
});

test("matching state cookies support the configured callback subpath", async () => {
    assert.equal(
        await forwardedUrl(
            request(`/previous-callback/?state=${state}&code=x`, {
                destination: "/account"
            }),
            { redirectUriPath: "/previous-callback/" }
        ),
        "https://app.test/account"
    );
});

for (const basePath of ["", "/app"]) {
    test(`home callbacks preserve ordinary visits and clean expired responses: ${
        basePath || "/"
    }`, async () => {
        const { proxy } = await loadProxy(undefined, { basePath });
        for (const suffix of ["", "?tab=security#methods", "?state=application-state&tab=security"]) {
            assert.equal(
                (await proxy(request(`${basePath}/${suffix}`, { basePath }))).headers.get(
                    "x-middleware-next"
                ),
                "1"
            );
        }
        for (const outcome of ["code=expired&", "error=login_required&", ""]) {
            const req = request(`${basePath}/?${outcome}state=${state}&tab=security`, { basePath });
            const originalUrl = req.url;
            assert.equal(await forwardedUrl(req), `https://app.test${basePath}/?tab=security`);
            assert.equal(req.url, originalUrl);
        }
    });

    test(`custom callback without an oidc-spa response renders home: ${basePath || "/"}`, async () => {
        for (const query of [
            "",
            "?state=application-state&tab=security",
            "?state=foreign&code=foreign"
        ]) {
            assert.equal(
                await forwardedUrl(request(`${basePath}/openid-callback/${query}`, { basePath }), {
                    redirectUriPath: "/openid-callback/"
                }),
                `https://app.test${basePath}/`
            );
        }
    });

    test(`state-only logout callbacks restore their destination: ${basePath || "/"}`, async () => {
        for (const redirectUriPath of ["/", "/openid-callback/"]) {
            assert.equal(
                await forwardedUrl(
                    request(`${basePath}${redirectUriPath}?state=${state}`, {
                        basePath,
                        destination: `${basePath}/pricing?plan=pro`
                    }),
                    { redirectUriPath }
                ),
                `https://app.test${basePath}/pricing?plan=pro`
            );
        }
    });

    test(`cookie destinations are restricted to this application: ${basePath || "/"}`, async () => {
        const { proxy } = await loadProxy(undefined, { basePath, redirectUriPath: "/openid-callback/" });
        const invalid = [
            "//other.test/app/account",
            "//[",
            `//user@app.test${basePath}/account`,
            `//:password@app.test${basePath}/account`,
            `//user:password@app.test${basePath}/account`,
            ...(basePath
                ? ["/elsewhere/", "/app2/account", "/app/../elsewhere/", "/app/%2e%2e/elsewhere/"]
                : [])
        ];
        for (const destination of invalid) {
            assert.equal(
                (
                    await proxy(
                        request(`${basePath}/openid-callback/?state=${state}`, { basePath, destination })
                    )
                ).headers.get("x-middleware-next"),
                "1",
                destination
            );
        }
        for (const destination of [basePath || "/", `${basePath}/`, `${basePath}/account`]) {
            assert.equal(
                await forwardedUrl(
                    request(`${basePath}/openid-callback/?state=${state}`, {
                        basePath,
                        destination
                    }),
                    { redirectUriPath: "/openid-callback/" }
                ),
                `https://app.test${destination}`
            );
        }
    });
}

test("HEAD callbacks forward HEAD and return no document body", async () => {
    const req = request(`/openid-callback/?state=${state}`, { method: "HEAD", destination: "/account" });
    let calls = 0;
    const { proxy } = await loadProxy(
        async (url, options) => {
            calls++;
            assert.equal(url.href, "https://app.test/account");
            assert.equal(options.method, "HEAD");
            return new Response("unused body", { headers: { "x-destination": "account" } });
        },
        { redirectUriPath: "/openid-callback/" }
    );
    const response = await proxy(req);
    assert.equal(calls, 1);
    assert.equal(response.body, null);
    assert.equal(response.headers.get("x-destination"), "account");
});

test("non-navigation callback methods and invalid callback configuration pass through", async () => {
    for (const method of ["POST", "PUT", "DELETE"]) {
        const { proxy } = await loadProxy(undefined, { redirectUriPath: "/openid-callback/" });
        assert.equal(
            (await proxy(request("/openid-callback/", { method }))).headers.get("x-middleware-next"),
            "1"
        );
    }
    for (const redirectUriPath of ["/../outside/", "/callback", "/#fragment/", "/?tab=security/"]) {
        const { proxy } = await loadProxy(undefined, { basePath: "/app", redirectUriPath });
        assert.equal(
            (await proxy(request(`/app/?state=${state}`, { basePath: "/app" }))).headers.get(
                "x-middleware-next"
            ),
            "1"
        );
    }
});

test("Next configuration passes the home default and configured callback path to early initialization", async () => {
    for (const basePath of [undefined, "/app"]) {
        for (const redirectUriPath of [undefined, "/openid-callback/", '/callback-"quoted"/']) {
            const config = await withOidcSpa({ basePath }, { redirectUriPath })(
                "phase-production-build",
                { defaultConfig: {} }
            );
            assert.equal(config.skipTrailingSlashRedirect, true);
            assert.equal(config.env.OIDC_SPA_NEXTJS_REDIRECT_URI_PATH, redirectUriPath ?? "/");
            let received;
            await load('import "./src/nextjs-plugin/client";', {
                globals: {
                    process: { env: config.env },
                    capture: params => {
                        received = params;
                    }
                },
                stubs: {
                    "../entrypoint":
                        "export function oidcEarlyInit(params) { capture(params); return { shouldLoadApp: true }; }"
                }
            });
            assert.equal(received.redirectUriPath, redirectUriPath ?? "/");
            assert.equal(received.BASE_URL, `${basePath ?? ""}/`);
            assert.equal(received.enableRoutingCookie, true);
            assert.equal("ssr" in received, false);
            assert.equal("useLegacyRedirectUri" in received, false);
            assert.equal("OIDC_SPA_NEXTJS_USE_LEGACY_REDIRECT_URI" in config.env, false);
        }
    }
});

test("generated matchers cover only the configured callback with Next's base-path handling", async t => {
    const { getMiddlewareMatchers } = require("next/dist/build/analysis/get-page-static-info.js");
    const {
        getMiddlewareRouteMatcher
    } = require("next/dist/shared/lib/router/utils/middleware-route-matcher.js");
    for (const basePath of ["", "/app"]) {
        const root = await project(t);
        for (const redirectUriPath of [
            "/",
            "/openid-callback/",
            "/callback.v1/",
            "/callback:done/",
            "/callback(1)/",
            "/nested/../callback/"
        ]) {
            await generateProxy({
                ...generationParams(root),
                nextConfig: { basePath, env: { OIDC_SPA_NEXTJS_REDIRECT_URI_PATH: redirectUriPath } }
            });
            const source = await readFile(join(root, "proxy.ts"), "utf8");
            const config = JSON.parse(source.match(/export const config = ([\s\S]*);\s*$/)[1]);
            const matches = getMiddlewareRouteMatcher(
                getMiddlewareMatchers(config.matcher, { basePath })
            );
            const callbackPath = new URL(`https://app.test${basePath}${redirectUriPath}`).pathname;
            assert.equal(matches(callbackPath, { headers: {} }, { state }), true);
            assert.equal(matches(callbackPath, { headers: {} }, {}), redirectUriPath !== "/");
            assert.equal(matches(`${basePath}/unrelated`, { headers: {} }, { state }), false);
            if (redirectUriPath === "/callback.v1/") {
                assert.equal(matches(`${basePath}/callbackXv1/`, { headers: {} }, { state }), false);
            }
            if (basePath) assert.equal(matches("/openid-callback/", { headers: {} }, { state }), false);
        }
    }
});
