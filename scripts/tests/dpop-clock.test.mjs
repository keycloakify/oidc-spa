import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build } from "esbuild";

// Keep core initialization, token conversion, DPoP stores and interceptors real.
// Only the authorization exchange and browser activity source are simulated.
const stubs = {
    "./earlyInit_prModuleCreateOidc": `
        export const prModuleCreateOidc = Promise.resolve({
            registerExports_DPoP: exports => { fixture.dpop = exports; },
            registerExports_tokenSubstitution: exports => { fixture.tokenSubstitution = exports; }
        });
    `,
    "../vendor/frontend/oidc-client-ts": `
        export class UserManager {
            constructor(settings) { this.settings = settings; }
            async getUser() { return JSON.parse(this.settings.userStore.store.getItem("user")); }
            async signinRedirect({ state }) { fixture.redirect = state.rootRelativeReturnToUrl; }
            signinRedirectCallback() { return this.exchangeTokens(); }
            async exchangeTokens() {
                if (this.settings.dpop) {
                    const keys = this.keys ??= await window.crypto.subtle.generateKey(
                        { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]
                    );
                    await this.settings.dpop.store.set(this.settings.client_id, { keys });
                    fixture.lastKeys = keys;
                    fixture.beforeExchange?.();
                    if (!fixture.skipExchange) {
                        await window.fetch("https://auth.test/token", {
                            method: "POST",
                            headers: { DPoP: "generateDPoPProof(" + JSON.stringify({
                                url: "https://auth.test/token", httpMethod: "POST", keyPair: keys
                            }) + ")" }
                        });
                    }
                }
                return fixture.issueTokens(this.settings);
            }
        }
        export class WebStorageStateStore {
            constructor({ store }) { this.store = store; }
        }
        export class InMemoryWebStorage {}
    `,
    "./loginSilent": `
        export const createLoginSilent = ({ oidcClientTsUserManager }) => {
            let firstCall = true;
            return {
                loginSilent: async () => {
                    if (firstCall) {
                        firstCall = false;
                        return {
                            outcome: "got auth response from iframe",
                            authResponse: { state: "fixture-state", code: "fixture-code" }
                        };
                    }
                    return {
                        outcome: "token refreshed using refresh token",
                        oidcClientTsUser: await oidcClientTsUserManager.exchangeTokens()
                    };
                }
            };
        };
    `,
    "./evtIsUserActive": `
        export const createEvtIsUserActive = () => ({
            subscribe: () => ({ unsubscribe() {} })
        });
    `
};

const { outputFiles } = await build({
    stdin: {
        contents: `
            export { createOidc, registerExports_earlyInit, registerExports_DPoP, registerExports_tokenSubstitution } from "./src/core/createOidc";
            export { DPoP } from "./src/core/earlyInit_DPoP";
            export { tokenSubstitution } from "./src/core/earlyInit_tokenSubstitution";
            export { setHomeUrlAndValidRedirectUri } from "./src/core/earlyInit_homeUrlAndValidRedirectUri";
            export { createGetAppServerDateNow } from "./src/tools/createGetAppServerDateNow";
            export { createOidcClientTsUserToTokens } from "./src/core/oidcClientTsUserToTokens";
            export { fnv1aHashToHex } from "./src/tools/fnv1aHashToHex";
        `,
        resolveDir: fileURLToPath(new URL("../../", import.meta.url))
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: [
        {
            name: "dpop-clock-fixture",
            setup(build) {
                build.onResolve({ filter: /.*/ }, ({ path }) =>
                    Object.hasOwn(stubs, path) ? { path, namespace: "fixture" } : undefined
                );
                build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
                    contents: stubs[path]
                }));
            }
        }
    ]
});

const flush = async () => {
    for (let i = 0; i < 80; i++) await Promise.resolve();
};
const epoch = 1_700_000_000_000;
const encodeJwt = claims =>
    `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${"A".repeat(86)}`;
const readProof = proof => JSON.parse(Buffer.from(proof.split(".")[1], "base64url"));

function storage() {
    const values = new Map();
    return {
        get length() {
            return values.size;
        },
        key: index => [...values.keys()][index] ?? null,
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };
}

async function load(options = {}) {
    let mono = 0;
    let sleepMs = 0;
    let skew = 120_000;
    let timerId = 0;
    const timers = new Map();
    const listeners = new Set();
    const heads = [];
    const exchanges = [];
    const resources = [];
    const resourceRequests = [];
    const navigator = { onLine: options.online ?? true };
    const localNow = () => epoch + mono + sleepMs + skew;
    const serverNow = () => epoch + mono + sleepMs;
    const appNow = () => serverNow() + 10_000;
    const setTimeout = (callback, delay = 0) => {
        const id = ++timerId;
        timers.set(id, { callback, at: mono + delay });
        return id;
    };
    const clearTimeout = id => timers.delete(id);
    class Clock extends Date {
        static now() {
            return localNow();
        }
    }
    class XMLHttpRequest {
        open() {}
        setRequestHeader() {}
        send() {}
    }
    const response = (headers = {}, status = 200) =>
        new Response(null, {
            status,
            headers: { Date: new Date(appNow()).toUTCString(), ...headers }
        });
    const fixture = {
        skipExchange: options.skipExchange,
        beforeExchange: options.beforeExchange && (() => options.beforeExchange(browser)),
        issueTokens: settings => {
            const iat = Math.floor(serverNow() / 1000);
            fixture.accessToken = encodeJwt({ iat, exp: iat + 3600 });
            return {
                access_token: fixture.accessToken,
                id_token: encodeJwt({ sub: "user", sid: "session", iat, exp: iat + 3600 }),
                refresh_token: "opaque-refresh-token",
                scope: settings.scope,
                token_type: settings.dpop ? fixture.tokenType : "Bearer",
                __oidc_spa_localTimeWhenTokenIssued: localNow(),
                __oidc_spa_tokenResponse: { expires_in: 3600 }
            };
        },
        tokenType: "DPoP"
    };
    const location = new URL("https://app.test/app/route");
    const document = { cookie: "", addEventListener() {}, removeEventListener() {} };
    const window = {
        location,
        document,
        WebSocket: class {
            send() {}
        },
        crypto: webcrypto,
        setTimeout,
        clearTimeout,
        addEventListener: (type, callback) => {
            if (type === "online") listeners.add(callback);
        },
        removeEventListener: (type, callback) => {
            if (type === "online") listeners.delete(callback);
        },
        fetch: async (input, init) => {
            const request = new Request(input, init);
            if (request.method === "HEAD") {
                heads.push(request);
                return options.head ? options.head(browser, request) : response();
            }
            if (request.url === "https://auth.test/token") {
                exchanges.push(readProof(request.headers.get("DPoP")));
                return new Response(null);
            }
            assert.equal(request.url, "https://api.test/todos");
            resourceRequests.push(request);
            if (request.headers.has("DPoP")) {
                resources.push(readProof(request.headers.get("DPoP")));
            }
            return new Response(null);
        }
    };
    const module = { exports: {} };
    const browser = {
        sessionStorage: storage(),
        heads,
        exchanges,
        resources,
        resourceRequests,
        fixture,
        window,
        response,
        localNow,
        serverNow,
        appNow,
        setSkew: value => {
            skew = value;
        },
        elapse: ms => {
            mono += ms;
        },
        sleep: ms => {
            sleepMs += ms;
        },
        setOnline: () => {
            navigator.onLine = true;
            for (const listener of [...listeners]) listener();
        },
        advance: async ms => {
            const target = mono + ms;
            await flush();
            while (true) {
                const next = [...timers.entries()]
                    .filter(([, timer]) => timer.at <= target)
                    .sort((a, b) => a[1].at - b[1].at)[0];
                if (next === undefined) break;
                const [id, timer] = next;
                timers.delete(id);
                mono = timer.at;
                timer.callback();
                await flush();
            }
            mono = target;
        }
    };
    runInNewContext(outputFiles[0].text, {
        module,
        require: createRequire(import.meta.url),
        console,
        fixture,
        window,
        location,
        document,
        navigator,
        crypto: webcrypto,
        XMLHttpRequest,
        URL,
        URLSearchParams,
        Uint8Array,
        TextEncoder,
        Request,
        Response,
        Headers,
        FormData,
        Blob,
        AbortController,
        DOMException,
        atob,
        btoa,
        Date: Clock,
        performance: { now: () => mono },
        setTimeout,
        clearTimeout,
        fetch: (...args) => window.fetch(...args),
        localStorage: storage(),
        sessionStorage: browser.sessionStorage,
        history: { pushState() {} },
        BroadcastChannel: class {
            postMessage() {}
        }
    });
    const api = module.exports;
    browser.persistUser = (scope, user) => {
        const configId = api.fnv1aHashToHex(
            JSON.stringify({
                issuerUri: "https://auth.test",
                clientId: "app",
                scopes: ["openid", scope]
            })
        );
        const key = `oidc-spa:lazy-session-storage:${configId}:user`;
        browser.sessionStorage.setItem("oidc-spa:more-than-one-instance-cant-use-iframe", "true");
        browser.sessionStorage.setItem(key, JSON.stringify(user));
        return key;
    };
    browser.convertTokens = params =>
        api
            .createOidcClientTsUserToTokens({
                configId: "test",
                exports_DPoP: undefined,
                exports_tokenSubstitution: undefined,
                validRedirectUri: "https://app.test/app/",
                log: undefined
            })
            .oidcClientTsUserToTokens(params);
    browser.createGetAppServerDateNow = () =>
        api.createGetAppServerDateNow({ urlToSendHeadRequestTo: "https://app.test/app/" });
    api.setHomeUrlAndValidRedirectUri({ BASE_URL: "/app/", redirectUriPath: "/" });
    api.registerExports_earlyInit({
        shouldLoadApp: true,
        enableRoutingCookie: false,
        getRedirectAuthResponse: () => ({ authResponse: undefined })
    });
    api.DPoP({ mode: options.mode ?? "auto" }).enableDPoP();
    if (options.tokenSubstitution) {
        api.tokenSubstitution({
            trustedExternalResourceServers: ["api.test"]
        }).enableTokenSubstitution();
    }
    await flush();
    if (options.tokenSubstitution) {
        api.registerExports_tokenSubstitution(fixture.tokenSubstitution);
    }
    const original = fixture.dpop;
    api.registerExports_DPoP({
        ...original,
        createDPoPStore: params => original.createDPoPStore({ ...params, implementation: "in memory" })
    });
    browser.create = overrides =>
        api.createOidc({
            issuerUri: "https://auth.test",
            clientId: "app",
            sessionRestorationMethod: "iframe",
            __oidcProviderMetadata: {
                authorization_endpoint: "https://auth.test/authorize",
                dpop_signing_alg_values_supported: ["ES256"]
            },
            ...overrides
        });
    return browser;
}

test("opaque-token lifetimes use server time while preserving the measured request age", async () => {
    const browser = await load();
    const user = browser.fixture.issueTokens({ scope: "openid" });
    user.access_token = "opaque_access_token";
    user.__oidc_spa_localTimeWhenTokenIssued -= 250;
    user.__oidc_spa_tokenResponse = { expires_in: 300, refresh_expires_in: 1_800 };

    const tokens = await browser.convertTokens({
        oidcClientTsUser: user,
        currentGetServerDateNow: browser.serverNow
    });

    const issuedAt = browser.serverNow() - 250;
    assert.equal(tokens.getServerDateNow(), browser.serverNow());
    assert.equal(tokens.issuedAtTime, issuedAt);
    assert.equal(tokens.accessTokenExpirationTime, issuedAt + 300_000);
    assert.equal(tokens.refreshTokenExpirationTime, issuedAt + 1_800_000);
    assert.equal(browser.heads.length, 0);
});

test("restoring opaque tokens without a previous clock has a usable local fallback", async () => {
    const browser = await load();
    const user = browser.fixture.issueTokens({ scope: "openid" });
    user.access_token = "opaque_access_token";
    user.__oidc_spa_tokenResponse = { expires_in: 300 };

    const tokens = await browser.convertTokens({
        oidcClientTsUser: user,
        currentGetServerDateNow: undefined
    });

    assert.equal(tokens.getServerDateNow(), browser.localNow());
    assert.equal(tokens.issuedAtTime, user.__oidc_spa_localTimeWhenTokenIssued);
    assert.equal(tokens.accessTokenExpirationTime, tokens.issuedAtTime + 300_000);
});

test("opaque tokens with uncertain timing remeasure instead of reusing the previous clock", async () => {
    const browser = await load();
    const user = browser.fixture.issueTokens({ scope: "openid" });
    user.access_token = "opaque_access_token";
    user.__oidc_spa_localTimeWhenTokenIssued = null;
    user.__oidc_spa_tokenResponse = { expires_in: 300, refresh_expires_in: 1_800 };

    const tokens = await browser.convertTokens({
        oidcClientTsUser: user,
        currentGetServerDateNow: () => browser.serverNow() - 120_000
    });

    const measuredNow = browser.appNow() + 500;
    assert.equal(browser.heads.length, 1);
    assert.equal(tokens.getServerDateNow(), measuredNow);
    assert.equal(tokens.issuedAtTime, measuredNow);
    assert.equal(tokens.accessTokenExpirationTime, measuredNow + 300_000);
    assert.equal(tokens.refreshTokenExpirationTime, measuredNow + 1_800_000);
    browser.sleep(120_000);
    assert.equal(tokens.getServerDateNow(), measuredNow + 120_000);
});

test("failed timing recovery preserves opaque tokens and uses local time consistently", async () => {
    const browser = await load({ head: () => new Response(null) });
    const user = browser.fixture.issueTokens({ scope: "openid" });
    user.access_token = "opaque_access_token";
    user.__oidc_spa_localTimeWhenTokenIssued = null;
    user.__oidc_spa_tokenResponse = { expires_in: 300 };

    const tokens = await browser.convertTokens({
        oidcClientTsUser: user,
        currentGetServerDateNow: () => browser.serverNow() - 120_000
    });

    assert.equal(tokens.accessToken, user.access_token);
    assert.equal(tokens.getServerDateNow(), browser.localNow());
    assert.equal(tokens.issuedAtTime, browser.localNow());
    assert.equal(tokens.accessTokenExpirationTime, browser.localNow() + 300_000);
    assert.equal(browser.heads.length, 1);
});

test("a fresh access-token timestamp supersedes a retained ID token during restoration", async () => {
    const browser = await load();
    const user = browser.fixture.issueTokens({ scope: "openid" });
    user.id_token = encodeJwt({ sub: "user", iat: (epoch - 600_000) / 1_000 });

    const tokens = await browser.convertTokens({
        oidcClientTsUser: user,
        currentGetServerDateNow: undefined
    });

    assert.equal(tokens.getServerDateNow(), browser.serverNow());
    assert.equal(tokens.issuedAtTime, browser.serverNow());
    assert.equal(browser.heads.length, 0);
});

for (const { scenario, hasRefreshToken, refreshExpiresIn, elapsed } of [
    { scenario: "expired refresh token", hasRefreshToken: true, refreshExpiresIn: 3600, elapsed: 3601 },
    { scenario: "unknown refresh lifetime", hasRefreshToken: true, elapsed: 3601 },
    { scenario: "expired access token only", hasRefreshToken: false, elapsed: 3601 },
    { scenario: "10 seconds left and no refresh token", hasRefreshToken: false, elapsed: 3590 }
]) {
    test(`a restored scope redirects to the requested route (${scenario})`, async () => {
        const browser = await load();
        browser.window.document.visibilityState = "visible";
        const user = browser.fixture.issueTokens({
            scope: "openid resource:vault",
            dpop: true
        });
        if (hasRefreshToken) {
            user.__oidc_spa_tokenResponse.refresh_expires_in = refreshExpiresIn;
        } else {
            delete user.refresh_token;
        }
        browser.elapse(elapsed * 1000);
        const vaultKey = browser.persistUser("resource:vault", user);
        const rootKey = browser.persistUser(
            "profile",
            browser.fixture.issueTokens({ scope: "openid profile" })
        );
        const pending = browser.create({ sessionRestorationMethod: "foreground redirect" });
        await browser.advance(0);
        const oidc = await pending;

        void oidc.getAccessToken({
            scopes: ["resource:vault"],
            returnToUrl: "https://app.test/app/vault"
        });
        await browser.advance(0);

        assert.equal(browser.fixture.redirect, "/app/vault");
        assert.equal(browser.exchanges.length, 0);
        assert.ok(browser.sessionStorage.getItem(rootKey));
        if (elapsed >= user.__oidc_spa_tokenResponse.expires_in) {
            assert.equal(browser.sessionStorage.getItem(vaultKey), null);
        }
    });
}

test("the first proof uses app time, then token-derived time takes precedence", async () => {
    const browser = await load();
    const oidc = await browser.create();
    assert.equal(browser.heads.length, 1);
    const head = browser.heads[0];
    assert.equal(head.url, "https://app.test/app/");
    assert.equal(head.mode, "same-origin");
    assert.equal(head.cache, "no-store");
    assert.equal(head.credentials, "omit");
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.appNow() / 1000));
    const pendingToken = oidc.getAccessToken();
    await browser.advance(0);
    await browser.window.fetch("https://api.test/todos", {
        headers: { Authorization: `Bearer ${await pendingToken}` }
    });
    assert.equal(browser.resources[0].iat, Math.floor(browser.serverNow() / 1000));
});

test("auto uses the returned token type for each access token and keeps sending refresh proofs", async () => {
    const browser = await load();
    browser.fixture.tokenType = "bEaReR";
    const oidc = await browser.create();

    for (const tokenType of ["bEaReR", "dPoP", "Bearer"]) {
        if (tokenType !== browser.fixture.tokenType) {
            browser.elapse(1_000);
            browser.fixture.tokenType = tokenType;
            await oidc.renewTokens();
            assert.equal(browser.exchanges.at(-1).iat, Math.floor(browser.serverNow() / 1000));
        }

        const pending = oidc.getTokens();
        await browser.advance(0);
        const tokens = await pending;
        const bound = tokenType === "dPoP";
        assert.equal(tokens.isAccessTokenDPoPBound, bound);
        assert.equal(tokens.isRefreshTokenDPoPBound, bound ? true : undefined);

        await browser.window.fetch("https://api.test/todos", {
            headers: { Authorization: `Bearer ${tokens.accessToken}` }
        });
        const { headers } = browser.resourceRequests.at(-1);
        assert.equal(headers.get("Authorization"), `${bound ? "DPoP" : "Bearer"} ${tokens.accessToken}`);
        assert.equal(headers.has("DPoP"), bound);
    }

    assert.equal(browser.exchanges.length, 3);
});

for (const tokenType of ["Bearer", "DPoP"]) {
    test(`fetch(Request, init) honors overrides for a ${tokenType} access token`, async () => {
        const browser = await load();
        browser.fixture.tokenType = tokenType;
        const oidc = await browser.create();
        const pending = oidc.getAccessToken();
        await browser.advance(0);
        const accessToken = await pending;

        const request = new Request("https://api.test/todos", {
            headers: { Authorization: "Bearer old-token" }
        });
        await browser.window.fetch(request, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            body: "new todo"
        });

        const [sent] = browser.resourceRequests;
        assert.equal(sent.method, "POST");
        assert.equal(await sent.text(), "new todo");
        assert.equal(sent.headers.get("Authorization"), `${tokenType} ${accessToken}`);
        assert.equal(sent.headers.has("DPoP"), tokenType === "DPoP");
        if (tokenType === "DPoP") assert.equal(browser.resources[0].htm, "POST");
    });

    test(`token substitution restores the real ${tokenType} token before DPoP processing`, async () => {
        const browser = await load({ tokenSubstitution: true });
        browser.fixture.tokenType = tokenType;
        const oidc = await browser.create();
        const pending = oidc.getAccessToken();
        await browser.advance(0);
        const placeholder = await pending;
        assert.match(placeholder, /_placeholder_/);

        await browser.window.fetch("https://api.test/todos", {
            headers: { Authorization: `Bearer ${placeholder}` }
        });

        const { headers } = browser.resourceRequests[0];
        assert.equal(headers.get("Authorization"), `${tokenType} ${browser.fixture.accessToken}`);
        assert.equal(headers.has("DPoP"), tokenType === "DPoP");
    });

    test(`a clock adjustment preserves the ${tokenType} scheme while renewal is in flight`, async () => {
        const browser = await load();
        browser.fixture.tokenType = tokenType;
        const oidc = await browser.create();
        const pending = oidc.getAccessToken();
        await browser.advance(0);
        const accessToken = await pending;

        browser.fixture.issueTokens = () => new Promise(() => {});
        browser.setSkew(0);
        await browser.advance(5_000);
        assert.equal(browser.heads.length, 2);

        await browser.window.fetch("https://api.test/todos", {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        assert.equal(
            browser.resourceRequests[0].headers.get("Authorization"),
            `${tokenType} ${accessToken}`
        );
        if (tokenType === "DPoP") {
            assert.equal(browser.resources[0].iat, Math.floor(browser.appNow() / 1000));
        } else {
            assert.equal(browser.resources.length, 0);
        }
    });
}

test("enforced rejects a Bearer access token at initialization", async () => {
    const browser = await load({ mode: "enforced" });
    browser.fixture.tokenType = "Bearer";
    await assert.rejects(browser.create(), /DPoP is enforced/);
});

test("enforced rejects a downgrade without publishing the token or blocking other clients", async () => {
    const browser = await load({ mode: "enforced" });
    const oidc = await browser.create();
    const changes = [];
    oidc.subscribeToTokensChange(tokens => changes.push(tokens));
    const pending = oidc.getTokens();
    await browser.advance(0);
    const initial = await pending;

    browser.elapse(1_000);
    browser.fixture.tokenType = "Bearer";
    await assert.rejects(oidc.renewTokens(), /DPoP is enforced/);
    assert.equal(changes.length, 0);
    const after = oidc.getTokens();
    await browser.advance(0);
    assert.equal(await after, initial);

    browser.fixture.tokenType = "DPoP";
    await browser.create({ clientId: "another-client" });
    await oidc.renewTokens();
    assert.equal(changes.length, 1);
    assert.equal(changes[0].isAccessTokenDPoPBound, true);
});

test("missing and unsupported token types do not implicitly authorize Bearer fallback", async () => {
    for (const tokenType of [undefined, "unknown", 42]) {
        const browser = await load();
        browser.fixture.tokenType = tokenType;
        await assert.rejects(browser.create(), /token_type/);
    }
});

test("multiple clients share one app-clock request", async () => {
    const browser = await load();
    await browser.create();
    await browser.create({ clientId: "another-client" });
    assert.equal(browser.heads.length, 1);
    assert.equal(browser.exchanges.length, 2);
});

test("DPoP-disabled or unsupported clients do not request the app clock", async () => {
    for (const overrides of [
        { disableDPoP: true },
        { __oidcProviderMetadata: { authorization_endpoint: "https://auth.test/authorize" } }
    ]) {
        const browser = await load();
        const oidc = await browser.create(overrides);
        const pending = oidc.getTokens();
        await browser.advance(0);
        const tokens = await pending;
        assert.equal(tokens.isAccessTokenDPoPBound, false);
        assert.equal(tokens.isRefreshTokenDPoPBound, false);
        assert.equal(browser.heads.length, 0);
    }
});

for (const [name, head] of [
    ["missing Date", () => new Response(null)],
    ["invalid Date", browser => browser.response({ Date: "invalid" })],
    ["invalid Age", browser => browser.response({ Age: "-1" })],
    ["overflowing Age", browser => browser.response({ Age: "9999999999999999999999999999" })],
    ["failed HTTP response", browser => browser.response({}, 405)],
    [
        "network failure",
        () => {
            throw new Error("offline");
        }
    ]
]) {
    test(`${name} falls back to local time without preventing initialization`, async () => {
        const browser = await load({ head });
        const oidc = await browser.create();
        assert.equal(oidc.isUserLoggedIn, true);
        assert.equal(browser.exchanges[0].iat, Math.floor(browser.localNow() / 1000));
    });
}

for (const freshDate of [true, false]) {
    const policy = freshDate ? "a fresh Date (Vercel)" : "an original Date";

    test(`a cache hit with ${policy} needs only one HEAD when clocks agree`, async () => {
        const browser = await load({
            head: browser =>
                browser.response({
                    Date: new Date(browser.appNow() - (freshDate ? 0 : 907_000)).toUTCString(),
                    Age: "907"
                })
        });
        browser.setSkew(10_000);
        await browser.create();
        assert.equal(browser.heads.length, 1);
        assert.equal(browser.exchanges[0].iat, Math.floor(browser.appNow() / 1000));
    });

    test(`the four-second tolerance includes half the round trip for ${policy}`, async () => {
        const browser = await load({
            head: browser => {
                const date = browser.appNow() - (freshDate ? 0 : 600_000);
                browser.elapse(1_000);
                return browser.response({ Date: new Date(date).toUTCString(), Age: "600" });
            }
        });
        browser.setSkew(14_000);
        const now = await browser.createGetAppServerDateNow();
        assert.equal(browser.heads.length, 1);
        assert.equal(now(), browser.appNow());
    });

    test(`a second HEAD identifies ${policy} when the local clock is wrong`, async () => {
        const browser = await load({
            head: browser => {
                const age = 600 + Math.floor((browser.serverNow() - epoch) / 1000);
                return browser.response({
                    Date: new Date(browser.appNow() - (freshDate ? 0 : age * 1000)).toUTCString(),
                    Age: String(age)
                });
            }
        });
        const pending = browser.create();
        await flush();
        await browser.advance(1_099);
        assert.equal(browser.heads.length, 1);
        await browser.advance(1);
        await pending;
        assert.equal(browser.heads.length, 2);
        assert.equal(browser.exchanges[0].iat, Math.floor(browser.appNow() / 1000));
    });
}

test("even a small Age needs a second HEAD when both offsets exceed four seconds", async () => {
    const browser = await load({
        head: browser => browser.response({ Age: browser.heads.length === 1 ? "2" : "0" })
    });
    // The local clock is 4,001 ms behind the first Date including the 500 ms rounding adjustment.
    browser.setSkew(6_499);
    const pending = browser.createGetAppServerDateNow();
    await browser.advance(1_100);
    const now = await pending;
    assert.equal(browser.heads.length, 2);
    // The cache entry expired between requests. Use the fresh second Date.
    assert.equal(now(), Math.floor(browser.appNow() / 1000) * 1000 + 500);
});

test("a slow first HEAD leaves no time for a second sample", async () => {
    const browser = await load({
        head: browser => {
            browser.elapse(2_000);
            return browser.response({ Age: "600" });
        }
    });
    assert.equal(await browser.createGetAppServerDateNow(), undefined);
    assert.equal(browser.heads.length, 1);
});

for (const [name, secondHead] of [
    ["unchanged Age", browser => browser.response({ Age: "600" })],
    ["a different cache age", browser => browser.response({ Age: "120" })],
    ["a jump in Date", browser => browser.response({ Date: new Date(epoch).toUTCString(), Age: "601" })],
    [
        "a failed request",
        () => {
            throw new Error("offline");
        }
    ]
]) {
    test(`the clock remains unknown after ${name} on the second HEAD`, async () => {
        const browser = await load({
            head: browser =>
                browser.heads.length === 1 ? browser.response({ Age: "600" }) : secondHead(browser)
        });
        const pending = browser.createGetAppServerDateNow();
        await browser.advance(1_100);
        assert.equal(await pending, undefined);
        assert.equal(browser.heads.length, 2);
    });
}

test("the second HEAD shares the original three-second deadline", async () => {
    const browser = await load({
        head: (browser, request) => {
            if (browser.heads.length === 1) return browser.response({ Age: "600" });
            return new Promise((resolve, reject) => {
                request.signal.addEventListener("abort", () => reject(request.signal.reason));
            });
        }
    });
    const pending = browser.createGetAppServerDateNow();
    await browser.advance(2_999);
    assert.equal(browser.heads.length, 2);
    assert.equal(browser.heads[1].signal.aborted, false);
    await browser.advance(1);
    assert.equal(browser.heads[1].signal.aborted, true);
    assert.equal(await pending, undefined);
});

test("a hanging HEAD request is aborted after three seconds and initialization continues", async () => {
    const browser = await load({
        head: (_browser, request) =>
            new Promise((resolve, reject) => {
                request.signal.addEventListener("abort", () => reject(request.signal.reason), {
                    once: true
                });
            })
    });
    const pending = browser.create();
    await flush();
    assert.equal(browser.exchanges.length, 0);
    await browser.advance(3_000);
    const oidc = await pending;
    assert.equal(oidc.isUserLoggedIn, true);
    assert.equal(browser.heads[0].signal.aborted, true);
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.localNow() / 1000));
});

test("an offline startup completes without restoring the session", async () => {
    const browser = await load({ online: false });
    const oidc = await browser.create();
    assert.equal(oidc.isUserLoggedIn, false);
    assert.equal(browser.exchanges.length, 0);
    assert.equal(browser.heads.length, 0);
});

test("the three-second probe timeout includes waiting for connectivity", async () => {
    const browser = await load({ online: false });
    const pending = browser.createGetAppServerDateNow();
    await browser.advance(3_000);
    assert.equal(await pending, undefined);
    assert.equal(browser.heads.length, 0);
    browser.setOnline();
    await flush();
    assert.equal(browser.heads.length, 0);
});

test("going online does not restart the probe timeout", async () => {
    const browser = await load({
        online: false,
        head: (_browser, request) =>
            new Promise((resolve, reject) => {
                request.signal.addEventListener("abort", () => reject(request.signal.reason), {
                    once: true
                });
            })
    });
    const pending = browser.createGetAppServerDateNow();
    await browser.advance(2_000);
    browser.setOnline();
    await flush();
    assert.equal(browser.heads.length, 1);
    await browser.advance(1_000);
    assert.equal(await pending, undefined);
    assert.equal(browser.heads[0].signal.aborted, true);
});

test("a local clock correction during the request does not corrupt the first proof", async () => {
    const browser = await load({
        head: browser => {
            browser.setSkew(0);
            browser.elapse(100);
            return browser.response();
        }
    });
    await browser.create();
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.appNow() / 1000));
});

test("the first-proof clock advances across sleep when performance.now pauses", async () => {
    const browser = await load({ beforeExchange: browser => browser.sleep(120_000) });
    await browser.create();
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.appNow() / 1000));
});

test("existing token time does not wait for a pending app-clock request", async () => {
    const browser = await load({ skipExchange: true, head: () => new Promise(() => {}) });
    const oidc = await browser.create();
    const pendingToken = oidc.getAccessToken();
    await browser.advance(0);
    await browser.window.fetch("https://api.test/todos", {
        headers: { Authorization: `Bearer ${await pendingToken}` }
    });
    assert.equal(browser.resources[0].iat, Math.floor(browser.serverNow() / 1000));
    await browser.window.fetch("https://auth.test/token", {
        method: "POST",
        headers: {
            DPoP: `generateDPoPProof(${JSON.stringify({
                url: "https://auth.test/token",
                httpMethod: "POST",
                keyPair: browser.fixture.lastKeys
            })})`
        }
    });
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.serverNow() / 1000));
});

test("a rejected app-clock registration resolves to local time", async () => {
    const browser = await load({ skipExchange: true });
    browser.fixture.dpop.registerGetAppServerDateNow({
        prGetAppServerDateNow: Promise.reject(new Error("unavailable"))
    });
    const store = browser.fixture.dpop.createDPoPStore({
        implementation: "in memory",
        configId: "manual",
        clientId: "manual"
    });
    const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
        "sign",
        "verify"
    ]);
    await store.set("manual", { keys });
    await browser.window.fetch("https://auth.test/token", {
        method: "POST",
        headers: {
            DPoP: `generateDPoPProof(${JSON.stringify({
                url: "https://auth.test/token",
                httpMethod: "POST",
                keyPair: keys
            })})`
        }
    });
    assert.equal(browser.exchanges[0].iat, Math.floor(browser.localNow() / 1000));
});
