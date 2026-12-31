import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { once } from "node:events";
import { Worker, workerData } from "node:worker_threads";
import { build } from "esbuild";
import {
    createHydrationRenderer,
    createRenderer,
    defineComponent,
    h,
    isReadonly,
    isRef,
    nextTick
} from "vue";
import { parse, compileScript } from "vue/compiler-sfc";
import { renderToString } from "vue/server-renderer";
import {
    createMemoryHistory,
    createRouter,
    isNavigationFailure,
    NavigationFailureType
} from "vue-router";

const { outputFiles, metafile } = await build({
    stdin: {
        contents: `
            export * from "./src/vue";
            export { setHomeUrlAndValidRedirectUri } from "./src/core/earlyInit_homeUrlAndValidRedirectUri";
            export { setRootRelativeOriginalLocationHref_earlyInit } from "./src/core/earlyInit_rootRelativeOriginalLocationHref";
        `,
        resolveDir: fileURLToPath(new URL("../../", import.meta.url))
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["vue"],
    write: false,
    metafile: true,
    plugins: [
        {
            name: "real-oidc-fixture",
            setup(build) {
                build.onResolve({ filter: /^\.\.\/core$/ }, args =>
                    args.importer.endsWith("/vue/createUtils.ts")
                        ? { path: "real-oidc", namespace: "fixture" }
                        : undefined
                );
                build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
                    contents:
                        "export const createOidc = params => globalThis.createOidc_fixture(params);"
                }));
            }
        }
    ]
});

// Compile the same reactive consumer that vue-tsc checks, including its template.
const consumerUrl = new URL("../../tests/vue/Consumer.vue", import.meta.url);
const { descriptor } = parse(readFileSync(consumerUrl, "utf8"), { filename: consumerUrl.pathname });
const consumerScript = compileScript(descriptor, { id: "oidc-consumer", inlineTemplate: true });
const consumerBuild = await build({
    stdin: { contents: consumerScript.content, loader: "ts" },
    format: "cjs",
    write: false
});
const consumerModule = { exports: {} };
runInNewContext(consumerBuild.outputFiles[0].text, {
    module: consumerModule,
    require: createRequire(import.meta.url)
});
const Consumer = consumerModule.exports.default;

function load({
    browser = true,
    createOidc,
    redirectUriPath = "/openid-callback/",
    initializeHomeUrl = true
} = {}) {
    const module = { exports: {} };
    const location = new URL("https://app.test/app/");
    let reloads = 0;
    location.reload = () => reloads++;
    const document = {};
    const listeners = new Map();
    const history = {
        pushState: (_state, _title, url) => (location.href = new URL(url, location).href),
        replaceState: (_state, _title, url) => (location.href = new URL(url, location).href)
    };
    const window = {
        location,
        document,
        history,
        setTimeout,
        clearTimeout,
        addEventListener: (type, listener) => listeners.set(type, listener),
        removeEventListener: (type, listener) => {
            if (listeners.get(type) === listener) listeners.delete(type);
        }
    };
    runInNewContext(outputFiles[0].text, {
        module,
        require: createRequire(import.meta.url),
        console,
        URL,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        alert() {},
        createOidc_fixture: createOidc,
        ...(browser ? { window, document, navigator: {} } : {})
    });
    const api = module.exports;
    if (browser && initializeHomeUrl)
        api.setHomeUrlAndValidRedirectUri({ BASE_URL: "/app/", redirectUriPath });
    api.setRootRelativeOriginalLocationHref_earlyInit({
        rootRelativeOriginalLocationHref: "/app/"
    });
    return { ...api, location, history, listeners, getReloads: () => reloads };
}

// Exercise real Vue component lifecycles and reactivity without a browser DOM.
const rendererOptions = {
    createElement: type => ({ type, children: [], props: {} }),
    createText: text => ({ text }),
    createComment: () => ({ text: "" }),
    setText: (node, text) => (node.text = text),
    setElementText: (node, text) => (node.children = [{ text }]),
    parentNode: node => node.parent,
    nextSibling: node => {
        const siblings = node.parent?.children ?? [];
        return siblings[siblings.indexOf(node) + 1];
    },
    patchProp: (node, key, _previous, value) => (node.props[key] = value),
    insert(node, parent, anchor) {
        if (node.parent) {
            const siblings = node.parent.children;
            siblings.splice(siblings.indexOf(node), 1);
        }
        const index = anchor ? parent.children.indexOf(anchor) : -1;
        parent.children.splice(index < 0 ? parent.children.length : index, 0, node);
        node.parent = parent;
    },
    remove(node) {
        const siblings = node.parent?.children;
        if (siblings) siblings.splice(siblings.indexOf(node), 1);
        node.parent = undefined;
    }
};
const renderer = createRenderer(rendererOptions);

function mount(component) {
    const root = { children: [] };
    const errors = [];
    const app = renderer.createApp(component);
    app.config.errorHandler = error => errors.push(error);
    app.mount(root);
    return { root, errors, unmount: () => app.unmount() };
}

function text(node) {
    return node.text ?? (node.children ?? []).map(text).join("");
}

const flush = async () => {
    await new Promise(resolve => setImmediate(resolve));
    await nextTick();
};

const realConfigs = { mode: "real", issuerUri: "https://auth.test", clientId: "app" };

function createTestRouter() {
    return createRouter({
        history: createMemoryHistory("/app/"),
        routes: [{ path: "/:pathMatch(.*)*", component: {} }]
    });
}

function loggedOut(login = () => new Promise(() => {})) {
    return {
        isUserLoggedIn: false,
        issuerUri: "https://auth.test",
        clientId: "app",
        validRedirectUri: "https://app.test/app/openid-callback/",
        initializationError: undefined,
        login
    };
}

// Run fatal initialization failures in isolation so node:test can observe the crash.
if (workerData?.failureStage) {
    const { oidcSpa } = load({
        createOidc: () => {
            if (workerData.failureStage === "client") throw new Error("unexpected core failure");
            return {
                ...loggedOut(),
                isUserLoggedIn: true,
                getUser: async () => {
                    throw new Error("unexpected getUser failure");
                },
                subscribeToUserChange: () => ({ unsubscribeFromUserChange() {} }),
                subscribeToAutoLogoutState: () => ({ unsubscribeFromAutoLogoutState() {} })
            };
        }
    });
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    void utils.getOidc();
    await flush();
    process.exit(0);
}

for (const failureStage of ["client", "user"]) {
    test(`unexpected ${failureStage} errors are fatal`, async () => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { failureStage } });
        await assert.rejects(
            once(worker, "exit"),
            failureStage === "client" ? /unexpected core failure/ : /Wrong assert: "\d+"/
        );
    });
}

test("Vue export exposes router-based utilities without a React runtime dependency", () => {
    for (const path of Object.keys(metafile.inputs)) {
        assert.doesNotMatch(path, /react|angular|tanstack/);
    }
    const { oidcSpa } = load();
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    assert.deepEqual(Object.keys(utils).sort(), ["enforceLogin", "getOidc", "useAutoLogout", "useOidc"]);
    const state = utils.useOidc();
    assert.equal(state.value.isOidcReady, false);
    assert.equal("suspensePromise" in state.value, false);
    assert.equal("withLoginEnforced" in utils, false);
});

test("useOidc initializes on mount and renders both states", async () => {
    const { oidcSpa } = load();
    let configCalls = 0;
    const utils = oidcSpa
        .withUser(() => assert.fail("must not create a logged-out user"))
        .withRuntimeConfigs(() => {
            configCalls++;
            return { mode: "mock", isUserInitiallyLoggedIn: false };
        })
        .createUtils();
    const app = mount(
        defineComponent({
            setup() {
                const { isOidcReady } = utils.useOidc();
                assert.equal(configCalls, 0);
                return () => (isOidcReady.value ? "Ready" : "Loading");
            }
        })
    );
    assert.equal(text(app.root), "Loading");
    await flush();
    assert.equal(text(app.root), "Ready");
    assert.equal(configCalls, 1);
    assert.deepEqual(app.errors, []);
    app.unmount();
});

test("the app renders during user creation and user refs update after refresh", async () => {
    const { oidcSpa } = load();
    let finishUser;
    const pendingUser = new Promise(resolve => (finishUser = resolve));
    let configCalls = 0;
    let userCalls = 0;
    let currentUser;
    const utils = oidcSpa
        .withUser(async ({ user_current }) => {
            userCalls++;
            currentUser = user_current;
            // Authenticated requests made by createUser must not deadlock.
            const oidc = await utils.getOidc({ assert: "user logged in" });
            assert.equal(await oidc.getAccessToken(), "mocked-access-token");
            if (userCalls === 1) await pendingUser;
            return { name: `User ${userCalls}`, canSeeAdminNavigation: true };
        })
        .withRuntimeConfigs(async () => {
            configCalls++;
            return { mode: "mock" };
        })
        .createUtils();
    const app = mount(() =>
        h("main", [
            h("p", "Public page"),
            h(Consumer, { useOidc: utils.useOidc }),
            h(Consumer, { useOidc: utils.useOidc })
        ])
    );
    const { user: projectedUser } = utils.useOidc();
    assert.equal(text(app.root), "Public page");
    assert.equal(projectedUser.value, undefined);
    await flush();
    assert.equal(configCalls, 1);
    assert.equal(text(app.root), "Public page");
    const [oidc, other] = await Promise.all([utils.getOidc(), utils.getOidc()]);
    assert.equal(oidc, other);
    finishUser();
    await flush();
    assert.equal(text(app.root), "Public pageUser 1User 1");
    const { user: userRef } = utils.useOidc({ assert: "user logged in" });
    assert(isRef(userRef));
    assert(isReadonly(userRef));
    const firstUser = await oidc.getUser();
    assert.equal(userRef.value, firstUser);
    assert.equal(projectedUser.value, firstUser);
    await oidc.refreshUser();
    await nextTick();
    assert.equal(currentUser, firstUser);
    assert.equal(text(app.root), "Public pageUser 2User 2");
    assert.equal(projectedUser.value, userRef.value);
    assert.equal(configCalls, 1);
    assert.throws(() => utils.useOidc({ assert: "user not logged in" }), /logic error/);
    await assert.rejects(utils.getOidc({ assert: "user not logged in" }), /currently logged in/);
    assert.equal(app.errors.length, 0);
    app.unmount();
});

test("configuration failures render public content and throw from enforceLogin", async () => {
    const { oidcSpa, OidcInitializationError } = load();
    const cause = new Error("runtime configuration unavailable");
    const utils = oidcSpa
        .withUser(() => assert.fail("no user"))
        .withRuntimeConfigs(async () => {
            throw cause;
        })
        .createUtils();
    const app = mount(() => h("main", [h("p", "Public page"), h(Consumer, { useOidc: utils.useOidc })]));
    assert.equal(text(app.root), "Public page");
    await flush();
    assert.equal(text(app.root), "Public page");
    const state = utils.useOidc().value;
    assert.equal(state.isOidcReady, false);
    assert(state.initializationError instanceof OidcInitializationError);
    assert.equal(state.initializationError.cause.cause, cause);
    const oidc = await utils.getOidc();
    assert.equal(oidc.initializationError, state.initializationError);
    assert.equal(oidc.issuerUri, "https://not-resolved-yet");
    assert.equal(oidc.clientId, "not-resolved-yet");
    assert.equal(oidc.validRedirectUri, "https://app.test/app/openid-callback/");
    await assert.rejects(oidc.login({ doesCurrentHrefEnforceLogin: false }), error => {
        assert.equal(error, state.initializationError);
        return true;
    });
    assert.throws(() => utils.useOidc({ assert: "user logged in" }), /logic error/);
    await assert.rejects(
        utils.enforceLogin({ fullPath: "https://app.test/app/account" }, createTestRouter()),
        error => {
            assert.equal(error, oidc.initializationError);
            return true;
        }
    );
    app.unmount();
});

test("reactive template consumers safely skip user access when logged out", async () => {
    const { oidcSpa } = load();
    const utils = oidcSpa
        .withUser(() => assert.fail("a logged-out client has no user"))
        .withRuntimeConfigs({ mode: "mock", isUserInitiallyLoggedIn: false })
        .createUtils();
    const app = mount(() => h(Consumer, { useOidc: utils.useOidc }));
    await flush();
    assert.equal(text(app.root), "");
    assert.equal(utils.useOidc().value.isUserLoggedIn, false);
    assert.equal(app.errors.length, 0);
    app.unmount();
});

test("a second Vue instance renders the cached user and subsequent updates", async () => {
    let sharedOidc;
    const { oidcSpa } = load({ createOidc: () => sharedOidc });
    let revision = 0;
    const base = oidcSpa.withUser(() => ({ revision: ++revision }));
    const first = base.withRuntimeConfigs({ mode: "mock" }).createUtils();
    sharedOidc = await first.getOidc();
    const cachedUser = await sharedOidc.getUser();

    const utils = base.withRuntimeConfigs(realConfigs).createUtils();
    const Child = defineComponent({
        setup() {
            const { user } = utils.useOidc({ assert: "user logged in" });
            return () => String(user.value.revision);
        }
    });
    await utils.enforceLogin({ fullPath: "/" }, createTestRouter());
    const app = mount(Child);
    await flush();
    const oidc = await utils.getOidc();
    assert.equal(text(app.root), "1");
    assert.equal(await oidc.getUser(), cachedUser);
    await sharedOidc.refreshUser();
    await nextTick();
    assert.equal(text(app.root), "2");
    app.unmount();
});

test("a client with an already cached user populates the Vue ref", async () => {
    const user = { name: "Cached user" };
    const { oidcSpa } = load({
        createOidc: () => ({
            ...loggedOut(),
            isUserLoggedIn: true,
            getUser: async () => user,
            subscribeToUserChange: () => ({ unsubscribeFromUserChange() {} }),
            subscribeToAutoLogoutState: () => ({ unsubscribeFromAutoLogoutState() {} })
        })
    });
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    await utils.enforceLogin({ fullPath: "https://app.test/app/" }, createTestRouter());
    assert.equal(utils.useOidc({ assert: "user logged in" }).user.value, user);
});

test("a failed user factory cannot pass a protected route guard", async () => {
    const { oidcSpa, OidcInitializationError } = load();
    const utils = oidcSpa
        .withUser(async () => {
            throw new Error("invalid claims");
        })
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    const app = mount(() => h("main", [h("p", "Public page"), h(Consumer, { useOidc: utils.useOidc })]));
    await flush();
    const state = utils.useOidc().value;
    assert.equal(state.isOidcReady, false);
    assert(state.initializationError instanceof OidcInitializationError);
    await assert.rejects(
        utils.enforceLogin({ fullPath: "https://app.test/app/account" }, createTestRouter()),
        error => {
            assert.equal(error, state.initializationError);
            return true;
        }
    );
    assert.equal(text(app.root), "Public page");
    app.unmount();
});

for (const fullPath of ["/", "/account?tab=profile#details"]) {
    test(`route protection waits for user creation without a mounted component: ${fullPath}`, async () => {
        const { oidcSpa } = load();
        let finishUser;
        const pendingUser = new Promise(resolve => (finishUser = resolve));
        let token;
        const user = { name: "Alice" };
        const utils = oidcSpa
            .withUser(async () => {
                const oidc = await utils.getOidc({ assert: "user logged in" });
                token = await oidc.getAccessToken();
                await pendingUser;
                return user;
            })
            .withRuntimeConfigs({ mode: "mock" })
            .createUtils();
        let activated = false;
        const guard = utils
            .enforceLogin({ fullPath }, createTestRouter())
            .then(() => (activated = true));
        await flush();
        assert.equal(token, "mocked-access-token");
        assert.equal(activated, false);
        assert.equal(utils.useOidc().value.isOidcReady, false);
        finishUser();
        await guard;
        assert.equal(activated, true);
        assert.equal(utils.useOidc({ assert: "user logged in" }).user.value, user);
    });

    test(`route protection throws user-creation errors without a mounted component: ${fullPath}`, async () => {
        const { oidcSpa, OidcInitializationError } = load();
        const cause = new Error("profile unavailable");
        const utils = oidcSpa
            .withUser(() => {
                throw cause;
            })
            .withRuntimeConfigs({ mode: "mock" })
            .createUtils();
        let failure;
        await assert.rejects(utils.enforceLogin({ fullPath }, createTestRouter()), error => {
            failure = error;
            return error instanceof OidcInitializationError && error.message.includes(cause.message);
        });
        assert.equal(utils.useOidc().value.initializationError, failure);
        const oidc = await utils.getOidc({ assert: "user logged in" });
        assert.equal(await oidc.getAccessToken(), "mocked-access-token");
    });
}

for (const issuerUri of ["/realms/demo/", "https://auth.test/realms/demo/"]) {
    test(`Vue exposes failed client metadata without obscuring the error: ${issuerUri}`, async () => {
        let failure;
        const { oidcSpa, OidcInitializationError } = load({
            createOidc: () => {
                throw failure;
            }
        });
        failure = new OidcInitializationError({
            isAuthServerLikelyDown: false,
            messageOrCause: "initialization failed"
        });
        const utils = oidcSpa
            .withUser(() => ({}))
            .withRuntimeConfigs({
                mode: "real",
                issuerUri,
                clientId: "configured-client"
            })
            .createUtils();
        const app = mount(
            defineComponent({
                setup() {
                    const { initializationError } = utils.useOidc();
                    return () => h("span", initializationError.value?.message ?? "Loading");
                }
            })
        );
        await flush();
        assert.equal(text(app.root), failure.message);
        const state = utils.useOidc().value;
        assert.equal(state.isOidcReady, false);
        assert.equal(state.initializationError, failure);
        const oidc = await utils.getOidc();
        assert.equal(
            oidc.issuerUri,
            issuerUri.startsWith("/") ? "https://app.test/realms/demo" : "https://auth.test/realms/demo"
        );
        assert.equal(oidc.clientId, "configured-client");
        assert.equal(app.errors.length, 0);
        await assert.rejects(
            utils.enforceLogin({ fullPath: "https://app.test/app/account" }, createTestRouter()),
            error => error === failure
        );
        app.unmount();
    });
}

test("logged-out guards preserve the base path, query and fragment and stay pending", async () => {
    const calls = [];
    const { oidcSpa } = load({
        createOidc: () =>
            loggedOut(params => {
                calls.push(params);
                return new Promise(() => {});
            })
    });
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    let completed = false;
    void utils
        .enforceLogin({ fullPath: "/account?tab=profile#details" }, createTestRouter())
        .then(() => (completed = true));
    await flush();
    assert.equal(completed, false);
    assert.equal(calls[0].returnToUrl, "https://app.test/app/account?tab=profile#details");
    assert.equal(calls[0].doesCurrentHrefEnforceLogin, false);
    void utils.enforceLogin({ fullPath: "/" }, createTestRouter());
    await flush();
    assert.equal(calls[1].doesCurrentHrefEnforceLogin, true);
    void utils.useOidc({ assert: "user not logged in" }).login();
    assert.equal(calls[2].doesCurrentHrefEnforceLogin, false);
});

test("useAutoLogout stays inactive when logged out", async () => {
    const { oidcSpa } = load();
    const { useAutoLogout } = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs({ mode: "mock", isUserInitiallyLoggedIn: false })
        .createUtils();
    const app = mount(
        defineComponent({
            setup() {
                const state = useAutoLogout();
                return () => (state.value.shouldDisplayWarning ? "Warning" : "No warning");
            }
        })
    );
    await flush();
    assert.deepEqual(app.errors, []);
    assert.equal(text(app.root), "No warning");
    app.unmount();
});

test("auto-logout refs update consumers; pending navigation token redirects match React", async () => {
    let publishUser;
    let publishAutoLogout;
    let autoLogoutParams;
    const options = { warnUserSecondsBeforeAutoLogout: 12, returnToUrl: () => "/expired" };
    let authorization;
    const tokenCalls = [];
    const client = {
        ...loggedOut(),
        isUserLoggedIn: true,
        startAuthorization: params => {
            authorization = params;
        },
        getUser: async () => {
            publishUser({ user: { name: "Alice" } });
        },
        subscribeToUserChange: callback => {
            publishUser = callback;
            return { unsubscribeFromUserChange() {} };
        },
        setAutoLogoutParams: params => {
            autoLogoutParams = params;
        },
        subscribeToAutoLogoutState: callback => {
            publishAutoLogout = callback;
            return { unsubscribeFromAutoLogoutState: () => (publishAutoLogout = undefined) };
        },
        getTokens: async params => {
            tokenCalls.push(params);
            return { accessToken: "token" };
        }
    };
    const { oidcSpa, history, listeners } = load({ createOidc: () => client });
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    const Overlay = defineComponent({
        setup() {
            const autoLogoutState = utils.useAutoLogout(options);
            assert.ok(isReadonly(autoLogoutState));
            return () =>
                autoLogoutState.value.shouldDisplayWarning
                    ? String(autoLogoutState.value.secondsLeftBeforeAutoLogout)
                    : "No warning";
        }
    });
    const pending = mount(Overlay);
    pending.unmount();
    await flush();
    assert.equal(autoLogoutParams, undefined);
    assert.equal(publishAutoLogout, undefined);

    const app = mount(Overlay);
    assert.equal(text(app.root), "No warning");
    await flush();
    assert.equal(autoLogoutParams, options);
    const state = {
        shouldDisplayWarning: true,
        secondsLeftBeforeAutoLogout: 12,
        resetAutoLogoutCountdown() {}
    };
    publishAutoLogout(state);
    await nextTick();
    assert.equal(text(app.root), "12");
    app.unmount();
    assert.equal(publishAutoLogout, undefined);
    assert.equal(autoLogoutParams, options);
    const oidc = await utils.getOidc();
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    const router = createTestRouter();
    await router.push("/");
    router.beforeEach(to => utils.enforceLogin(to, router));
    router.beforeResolve(async () => {
        assert.equal(history.pushState, originalPushState);
        assert.equal(history.replaceState, originalReplaceState);
        assert.equal(listeners.has("popstate"), false);
        await oidc.getTokens();
        assert.equal(tokenCalls.at(-1).returnToUrl, "https://app.test/app/account?tab=profile");
        assert.equal(await oidc.getAccessToken(), "token");
        assert.equal(tokenCalls.at(-1).returnToUrl, "https://app.test/app/account?tab=profile");
        oidc.startAuthorization();
        assert.equal(authorization.returnToUrl, "https://app.test/app/account?tab=profile");
        oidc.startAuthorization({ returnToUrl: "/explicit" });
        assert.equal(authorization.returnToUrl, "/explicit");
        assert.equal(await oidc.getAccessToken({ doForceRefresh: true }), "token");
        assert.equal(tokenCalls.at(-1).returnToUrl, "https://app.test/app/account?tab=profile");
        await oidc.getAccessToken({
            doForceRefresh: true,
            returnToUrl: "https://app.test/app/explicit"
        });
        assert.equal(tokenCalls.at(-1).returnToUrl, "https://app.test/app/explicit");
    });
    await router.push("/account?tab=profile");
    oidc.startAuthorization();
    assert.equal(authorization.returnToUrl, undefined);
    assert.equal(history.pushState, originalPushState);
    assert.equal(listeners.size, 0);
    await oidc.getTokens({ doForceRefresh: true });
    assert.equal(tokenCalls.at(-1).returnToUrl, undefined);
});

test("Vue guards compare normalized URLs while preserving fragments and literal plus signs", async () => {
    const calls = [];
    const { oidcSpa, location, listeners } = load({
        createOidc: () =>
            loggedOut(params => {
                calls.push(params);
                return new Promise(() => {});
            })
    });
    const { enforceLogin } = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    const router = createTestRouter();
    location.href = "https://app.test/app/private/?q=two%20words#security";
    router.beforeEach(to => enforceLogin(to, router));

    void router.push("/private?q=two+words#security");
    await flush();
    assert.equal(calls[0].doesCurrentHrefEnforceLogin, true);
    assert.equal(calls[0].returnToUrl, undefined);
    assert.equal(listeners.has("pageshow"), false);

    for (const fullPath of ["/private?q=two%2Bwords#security", "/private?q=two+words#other"]) {
        void router.push(fullPath);
        await flush();
        assert.equal(calls.at(-1).doesCurrentHrefEnforceLogin, false);
        assert.equal(calls.at(-1).returnToUrl, "https://app.test/app" + fullPath);
    }
});

function createNavigationFixture() {
    const calls = [];
    const { oidcSpa, listeners } = load({
        createOidc: () => ({
            ...loggedOut(),
            isUserLoggedIn: true,
            getUser: async () => ({}),
            subscribeToUserChange: () => ({ unsubscribeFromUserChange() {} }),
            subscribeToAutoLogoutState: () => ({ unsubscribeFromAutoLogoutState() {} }),
            getTokens: async params => {
                calls.push(params);
                return { accessToken: "token" };
            }
        })
    });
    const { getOidc, enforceLogin } = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    const router = createTestRouter();
    router.beforeEach(async to => {
        if (to.path.startsWith("/private")) await enforceLogin(to, router);
    });
    return { getOidc, router, calls, listeners };
}

test("aborts, redirects and errors in later Vue guards release the destination", async () => {
    const { getOidc, router, calls, listeners } = createNavigationFixture();
    const oidc = await getOidc();
    const error = new Error("failed to load route");
    router.beforeResolve(to => {
        if (to.path === "/private/abort") return false;
        if (to.path === "/private/redirect") return "/public";
        if (to.path === "/private/error") throw error;
    });
    const checkCleanup = async () => {
        assert.equal(listeners.size, 0);
        await oidc.getTokens();
        assert.equal(calls.at(-1).returnToUrl, undefined);
    };
    const failure = await router.push("/private/abort");
    assert(isNavigationFailure(failure, NavigationFailureType.aborted));
    await checkCleanup();
    await router.push("/private/redirect");
    assert.equal(router.currentRoute.value.fullPath, "/public");
    await checkCleanup();
    await assert.rejects(router.push("/private/error"), e => e === error);
    await checkCleanup();
});

test("a late Vue cancellation cannot clear a newer navigation, even to the same URL", async () => {
    const { getOidc, router, calls, listeners } = createNavigationFixture();
    const oidc = await getOidc();
    const releases = [];
    router.beforeResolve(() => new Promise(resolve => releases.push(resolve)));
    const first = router.push("/private");
    await flush();
    const second = router.push("/private");
    await flush();
    releases[0]();
    assert(isNavigationFailure(await first, NavigationFailureType.cancelled));
    await oidc.getTokens();
    assert.equal(calls.at(-1).returnToUrl, "https://app.test/app/private");
    assert(listeners.has("pageshow"));
    releases[1]();
    await second;
    await oidc.getTokens();
    assert.equal(calls.at(-1).returnToUrl, undefined);
    assert.equal(listeners.size, 0);
});

test("a public Vue navigation supersedes a guard waiting for OIDC initialization", async () => {
    let finish;
    const { oidcSpa, listeners } = load({
        createOidc: () => new Promise(resolve => (finish = resolve))
    });
    const { enforceLogin } = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    const router = createTestRouter();
    router.beforeEach(to => {
        if (to.path === "/private") return enforceLogin(to, router);
    });
    const pending = router.push("/private");
    await flush();
    await router.push("/public");
    finish(loggedOut(() => assert.fail("Cancelled navigation triggered login")));
    assert(isNavigationFailure(await pending, NavigationFailureType.cancelled));
    assert.equal(listeners.size, 0);
});

test("a superseded guard cannot redirect to the error page when user creation fails", async () => {
    let rejectUser;
    const { oidcSpa, listeners } = load();
    const { enforceLogin } = oidcSpa
        .withUser(() => new Promise((_, reject) => (rejectUser = reject)))
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    const router = createTestRouter();
    router.beforeEach(async to => {
        if (to.path === "/private") {
            try {
                await enforceLogin(to, router);
            } catch {
                return "/authentication-error";
            }
        }
    });
    await router.push("/public");
    const pending = router.push("/private");
    await flush();
    assert(listeners.has("pageshow"));
    // Clicking the current page again cancels the guard without running beforeEach.
    const duplicate = await router.push("/public");
    assert(isNavigationFailure(duplicate, NavigationFailureType.duplicated));
    assert.equal(listeners.size, 0);
    rejectUser(new Error("profile unavailable"));
    assert(isNavigationFailure(await pending, NavigationFailureType.cancelled));
    assert.equal(router.currentRoute.value.fullPath, "/public");
});

for (const loggedIn of [false, true]) {
    test(`Back from ${
        loggedIn ? "step-up" : "login"
    } supersedes the pending Vue navigation`, async () => {
        const { oidcSpa, listeners, location } = load();
        const { enforceLogin, getOidc } = oidcSpa
            .withUser(() => ({}))
            .withRuntimeConfigs({ mode: "mock", isUserInitiallyLoggedIn: loggedIn })
            .createUtils();
        const router = createTestRouter();
        await router.push("/public?q=1#tab");
        const finished = [];
        router.afterEach((to, from, failure) => finished.push({ to, failure }));
        router.beforeEach(to => {
            if (to.path === "/private") return enforceLogin(to, router);
        });
        router.beforeResolve(async to => {
            if (to.path === "/private") await (await getOidc()).startAuthorization();
        });
        void router.push("/private");
        await flush();
        assert.equal(location.pathname, "/app/private");
        location.href = "https://app.test/app/public?q=1#tab";
        listeners.get("pageshow")({ persisted: false });
        assert.equal(finished.length, 0);
        listeners.get("pageshow")({ persisted: true });
        await flush();
        assert.equal(listeners.size, 0);
        assert.equal(finished.length, 1);
        assert(isNavigationFailure(finished[0].failure, NavigationFailureType.duplicated));
        assert.equal(finished[0].to.fullPath, "/public?q=1#tab");
        await router.push("/other");
        assert.equal(router.currentRoute.value.fullPath, "/other");
    });
}

test("token requests preserve the pending destination while the guard waits for user creation", async () => {
    let finishUser;
    let publishUser;
    const pendingUser = new Promise(resolve => (finishUser = resolve));
    const tokenCalls = [];
    const user = { name: "Alice" };
    const { oidcSpa } = load({
        createOidc: () => ({
            ...loggedOut(),
            isUserLoggedIn: true,
            subscribeToAutoLogoutState: () => ({ unsubscribeFromAutoLogoutState() {} }),
            subscribeToUserChange: callback => {
                publishUser = callback;
                return { unsubscribeFromUserChange() {} };
            },
            getUser: async () => {
                const oidc = await utils.getOidc({ assert: "user logged in" });
                await oidc.getAccessToken({ doForceRefresh: true });
                await pendingUser;
                publishUser({ user });
                return user;
            },
            getTokens: async params => {
                tokenCalls.push(params);
                return { accessToken: "token" };
            }
        })
    });
    const utils = oidcSpa
        .withUser(() => user)
        .withRuntimeConfigs(realConfigs)
        .createUtils();
    const guard = utils.enforceLogin({ fullPath: "/account?tab=profile#details" }, createTestRouter());
    await flush();
    assert.equal(utils.useOidc().value.isOidcReady, false);
    assert.equal(tokenCalls[0].returnToUrl, "https://app.test/app/account?tab=profile#details");
    finishUser();
    await guard;
    assert.equal(utils.useOidc({ assert: "user logged in" }).user.value, user);
});

test("server imports and reads never initialize browser authentication", async () => {
    const { oidcSpa } = load({ browser: false });
    const utils = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(() => assert.fail("server initialization"))
        .createUtils();
    assert.equal(utils.useOidc().value.isOidcReady, false);
    assert.throws(() => utils.useOidc({ assert: "user not logged in" }), /on the server/);
    await assert.rejects(utils.getOidc(), /can't be used on the server/);
    await assert.rejects(
        utils.enforceLogin({ fullPath: "https://app.test/app/account" }, createTestRouter()),
        /cannot be used on the server/
    );
    const markup = await renderToString(
        h("main", [
            h("p", "Public page"),
            h(
                defineComponent({
                    setup() {
                        const oidc = utils.useOidc();
                        assert.equal(utils.useAutoLogout().value.shouldDisplayWarning, false);
                        return () => h("span", oidc.value.isOidcReady ? "Ready" : "Loading");
                    }
                })
            )
        ])
    );
    assert.equal(markup, "<main><p>Public page</p><span>Loading</span></main>");
});

test("SSR-enabled hydration starts pending even when OIDC is already initialized", async () => {
    function createComponent(api, getRuntimeConfigs) {
        const { useOidc, getOidc } = api.oidcSpa
            .withUser(() => assert.fail("must not create a logged-out user"))
            .withRuntimeConfigs(getRuntimeConfigs)
            .createUtils();
        const Component = defineComponent({
            setup() {
                const { isOidcReady } = useOidc();
                return () => (isOidcReady.value ? "Ready" : "Loading");
            }
        });
        return { Component, getOidc, useOidc };
    }

    const server = createComponent(load({ browser: false }), () => assert.fail("server initialization"));
    const markup = await renderToString(h(server.Component));
    assert.equal(markup, "Loading");

    const api = load();
    const client = createComponent(api, () => ({ mode: "mock", isUserInitiallyLoggedIn: false }));
    await client.getOidc();
    assert.equal(client.useOidc().value.isOidcReady, true);

    const root = {
        children: [],
        hasChildNodes() {
            return this.children.length !== 0;
        },
        get firstChild() {
            return this.children[0];
        }
    };
    const serverNode = { nodeType: 3, data: markup, text: markup, parent: root };
    root.children.push(serverNode);
    const warnings = [];
    const app = createHydrationRenderer(rendererOptions).createApp(client.Component);
    app.config.warnHandler = warning => warnings.push(warning);
    app.mount(root, true);
    await nextTick();
    assert.deepEqual(warnings, []);
    assert.equal(root.children[0], serverNode);
    assert.equal(text(root), "Ready");
    app.unmount();
});

test("home redirect URIs agree in mock mode and initialization failures", async () => {
    const { oidcSpa } = load({ redirectUriPath: "/" });
    for (const runtimeConfigs of [
        { mode: "mock", isUserInitiallyLoggedIn: false },
        () => {
            throw new Error("config unavailable");
        }
    ]) {
        const { getOidc } = oidcSpa
            .withUser(() => ({}))
            .withRuntimeConfigs(runtimeConfigs)
            .createUtils();
        assert.equal((await getOidc()).validRedirectUri, "https://app.test/app/");
    }
});

test("failed initialization exposes the redirect URI once the home URL becomes known", async () => {
    const { oidcSpa, setHomeUrlAndValidRedirectUri } = load({ initializeHomeUrl: false });
    const { getOidc } = oidcSpa
        .withUser(() => ({}))
        .withRuntimeConfigs(() => {
            throw new Error("config unavailable");
        })
        .createUtils();
    const oidc = await getOidc();
    assert.equal(oidc.validRedirectUri, "redirect-uri-is-unknown");
    setHomeUrlAndValidRedirectUri({ BASE_URL: "/app/", redirectUriPath: "/openid-callback/" });
    assert.equal(oidc.validRedirectUri, "https://app.test/app/openid-callback/");
});
