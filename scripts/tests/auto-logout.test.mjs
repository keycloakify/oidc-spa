import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build } from "esbuild";

// Exercise the real core, countdown and public subscriptions. Replace the external
// OIDC exchange and activity source so sessions and inactivity are deterministic.
const stubs = {
    "../vendor/frontend/oidc-client-ts": `
        export class UserManager {
            constructor(settings) { this.settings = settings; }
            async signinRedirectCallback() { return fixture.tokensFor(this.settings); }
            async signinRedirect({ state }) { fixture.redirects.push(state.rootRelativeReturnToUrl); }
        }
        export class WebStorageStateStore {}
        export class InMemoryWebStorage {}
    `,
    "./loginSilent": `
        export const createLoginSilent = () => ({
            loginSilent: async () => fixture.renewal ?? ({
                outcome: "got auth response from iframe",
                authResponse: { state: "fixture-state", code: "fixture-code" }
            })
        });
    `,
    "./oidcClientTsUserToTokens": `
        export const createOidcClientTsUserToTokens = () => ({
            oidcClientTsUserToTokens: ({ oidcClientTsUser }) => oidcClientTsUser
        });
    `,
    "./evtIsUserActive": `
        export const createEvtIsUserActive = () => ({
            subscribe: callback => {
                fixture.activityListeners.add(callback);
                return { unsubscribe: () => fixture.activityListeners.delete(callback) };
            }
        });
    `
};

const { outputFiles } = await build({
    stdin: {
        contents: `
            export { createOidc, registerExports_earlyInit } from "./src/core/createOidc";
            export { setHomeUrlAndValidRedirectUri } from "./src/core/earlyInit_homeUrlAndValidRedirectUri";
        `,
        resolveDir: fileURLToPath(new URL("../../", import.meta.url))
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: [
        {
            name: "auto-logout-fixture",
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

function storage() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };
}

function load() {
    let now = 0;
    let timerId = 0;
    const timers = new Map();
    const setTimeout = (callback, delay = 0) => {
        const id = ++timerId;
        timers.set(id, { callback, at: now + delay });
        return id;
    };
    const clearTimeout = id => timers.delete(id);
    const activityListeners = new Set();
    const fixture = {
        activityListeners,
        redirects: [],
        tokensFor: ({ scope }) => ({
            accessToken: `token:${scope}`,
            accessTokenExpirationTime: Date.now() + 3_600_000,
            issuedAtTime: Date.now(),
            refreshTokenExpirationTime: scope.includes("opaque")
                ? undefined
                : scope.includes("infinite")
                ? new Date("9999-12-31T23:59:59.999Z").getTime()
                : Date.now() + 300_000,
            hasRefreshToken: true,
            idTokenClaims: { sub: "user", sid: "session" },
            getServerDateNow: () => Date.now()
        })
    };
    const module = { exports: {} };
    const location = new URL("https://app.test/");
    const document = { cookie: "", visibilityState: "visible", addEventListener() {} };
    runInNewContext(outputFiles[0].text, {
        module,
        require: createRequire(import.meta.url),
        console,
        AbortController,
        fetch: async () => new Response(null),
        URL,
        URLSearchParams,
        Uint8Array,
        btoa,
        setTimeout,
        clearTimeout,
        performance: { now: () => now },
        window: {
            location,
            document,
            crypto: webcrypto,
            setTimeout,
            clearTimeout,
            addEventListener() {}
        },
        location,
        document,
        navigator: { onLine: true },
        localStorage: storage(),
        sessionStorage: storage(),
        BroadcastChannel: class {
            postMessage() {}
        },
        fixture
    });

    const api = module.exports;
    api.setHomeUrlAndValidRedirectUri({ BASE_URL: "/", redirectUriPath: "/" });
    api.registerExports_earlyInit({
        shouldLoadApp: true,
        enableRoutingCookie: false,
        getRedirectAuthResponse: () => ({ authResponse: undefined })
    });

    const create = (overrides = {}) =>
        api.createOidc({
            issuerUri: "https://auth.test",
            clientId: "app",
            sessionRestorationMethod: "iframe",
            __oidcProviderMetadata: {
                authorization_endpoint: "https://auth.test/authorize"
            },
            ...overrides
        });

    async function advance(ms) {
        const target = now + ms;
        // Flush async initialization and countdown continuations between timer callbacks.
        for (let i = 0; i < 50; i++) await Promise.resolve();
        while (true) {
            const next = [...timers.entries()]
                .filter(([, timer]) => timer.at <= target)
                .sort((a, b) => a[1].at - b[1].at)[0];
            if (next === undefined) break;
            const [id, timer] = next;
            timers.delete(id);
            now = timer.at;
            timer.callback();
            for (let i = 0; i < 50; i++) await Promise.resolve();
        }
        now = target;
    }

    return {
        create,
        advance,
        fixture,
        activityListeners,
        setInactive: () => {
            for (const listener of activityListeners) {
                listener({ isUserActive: false, hasBeenInactiveForHowLongMs: 250_000 });
            }
        },
        setActive: () => {
            for (const listener of activityListeners) listener({ isUserActive: true });
        }
    };
}

test("one client shares raw ticks while each instance applies its own warning threshold", async () => {
    const browser = load();
    const owner = await browser.create({ warnUserSecondsBeforeAutoLogout: 30 });
    const follower = await browser.create({
        scopes: ["resource:vault"],
        warnUserSecondsBeforeAutoLogout: 60
    });
    const ownerStates = [];
    const followerStates = [];
    owner.subscribeToAutoLogoutState(state => ownerStates.push(state));
    const { unsubscribeFromAutoLogoutState } = follower.subscribeToAutoLogoutState(state =>
        followerStates.push(state)
    );

    assert.equal(browser.activityListeners.size, 1);
    browser.setInactive();
    await browser.advance(1_000);
    assert.equal(ownerStates.length, 0);
    assert.equal(followerStates.at(-1).secondsLeftBeforeAutoLogout, 49);

    await browser.advance(19_000);
    assert.equal(ownerStates.at(-1).secondsLeftBeforeAutoLogout, 30);
    browser.setActive();
    assert.equal(ownerStates.at(-1).shouldDisplayWarning, false);
    assert.equal(followerStates.at(-1).shouldDisplayWarning, false);

    unsubscribeFromAutoLogoutState();
    const count = followerStates.length;
    browser.setInactive();
    await browser.advance(1_000);
    assert.equal(followerStates.length, count);
});

test("a token request starting renewal keeps its return URL on foreground fallback", async () => {
    const browser = load();
    const oidc = await browser.create();
    const tokens = oidc.getTokens();
    await browser.advance(0);
    Object.assign(await tokens, {
        accessTokenExpirationTime: Date.now() + 10_000,
        issuedAtTime: Date.now() - 60_000
    });
    browser.fixture.renewal = { outcome: "other error", error: new Error("Session expired") };
    void oidc.getAccessToken({ returnToUrl: "/vault?tab=files#private" });
    await browser.advance(0);
    assert.deepEqual(browser.fixture.redirects, ["/vault?tab=files#private"]);
});

test("a background request cannot erase the destination of a shared renewal", async () => {
    const browser = load();
    const oidc = await browser.create();
    browser.fixture.renewal = { outcome: "other error", error: new Error("Session expired") };
    void oidc.renewTokens();
    void oidc.getTokens({ returnToUrl: "/first" });
    void oidc.getAccessToken({ returnToUrl: "/second" });
    void oidc.getTokens();
    await browser.advance(0);
    assert.deepEqual(browser.fixture.redirects, ["/second"]);
});

test("a scoped request joins a renewal started during the clock check", async () => {
    const browser = load();
    const oidc = await browser.create();
    const scopes = ["resource:vault"];
    const vault = await browser.create({ scopes });
    const renewal = Promise.withResolvers();
    browser.fixture.renewal = renewal.promise;
    void vault.getTokens({ returnToUrl: "/vault" });
    void vault.renewTokens();
    await browser.advance(0);
    void oidc.getAccessToken({ scopes });
    await browser.advance(0);
    renewal.resolve({ outcome: "other error", error: new Error("Session expired") });
    await browser.advance(0);
    assert.deepEqual(browser.fixture.redirects, ["/vault"]);
});

test("a completed renewal leaves no destination for the next renewal", async () => {
    const browser = load();
    const oidc = await browser.create();
    const renewal = oidc.renewTokens();
    await oidc.getTokens({ returnToUrl: "/previous" });
    await renewal;
    browser.fixture.renewal = { outcome: "other error", error: new Error("Session expired") };
    void oidc.renewTokens();
    await browser.advance(0);
    assert.deepEqual(browser.fixture.redirects, ["/"]);
});

test("requesting a token with different scopes does not start another logout routine", async () => {
    const browser = load();
    const oidc = await browser.create();
    const token = oidc.getAccessToken({ scopes: ["resource:vault"] });
    await browser.advance(0);
    assert.equal(await token, "token:openid resource:vault");
    assert.equal(browser.activityListeners.size, 1);
});

test("step-up claims select a separate token set but share the logout routine", async () => {
    const browser = load();
    const oidc = await browser.create();
    const claims = JSON.stringify({ id_token: { acr: { essential: true, values: ["eidas2"] } } });

    const primary = oidc.getTokens();
    const stepUp = oidc.getTokens({ authorizationParams: { claims } });
    await browser.advance(0);
    assert.notEqual(await stepUp, await primary);

    const repeated = oidc.getTokens({ authorizationParams: { claims } });
    const ordinary = oidc.getTokens();
    await browser.advance(0);
    assert.equal(await repeated, await stepUp);
    assert.equal(await ordinary, await primary);
    assert.equal(browser.activityListeners.size, 1);
});

for (const scope of ["opaque", "infinite"]) {
    test(`a follower with ${scope} token lifetime still receives the shared countdown`, async () => {
        const browser = load();
        await browser.create();
        const follower = await browser.create({ scopes: [scope] });
        const states = [];
        follower.subscribeToAutoLogoutState(state => states.push(state));
        assert.equal(browser.activityListeners.size, 1);
        browser.setInactive();
        await browser.advance(20_000);
        assert.equal(states.at(-1).secondsLeftBeforeAutoLogout, 30);
    });

    test(`an initial ${scope} token lifetime does not prevent a later routine from starting`, async () => {
        const browser = load();
        await browser.create({ scopes: [scope] });
        assert.equal(browser.activityListeners.size, 0);
        const owner = await browser.create();
        const states = [];
        owner.subscribeToAutoLogoutState(state => states.push(state));
        assert.equal(browser.activityListeners.size, 1);
        browser.setInactive();
        await browser.advance(20_000);
        assert.equal(states.at(-1).secondsLeftBeforeAutoLogout, 30);
    });
}

test("different clients and issuers keep independent logout routines", async () => {
    const browser = load();
    await browser.create();
    await browser.create({ clientId: "another-app" });
    await browser.create({ issuerUri: "https://another-auth.test" });
    assert.equal(browser.activityListeners.size, 3);
});
