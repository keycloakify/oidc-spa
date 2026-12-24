import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { build } from "esbuild";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const { outputFiles } = await build({
    stdin: {
        contents: `
            export * from "./src/tanstack-start-react";
            export { oidcSpa as reactSpa } from "./src/react";
            export { setHomeUrlAndValidRedirectUri } from "./src/core/earlyInit_homeUrlAndValidRedirectUri";
            export { setRootRelativeOriginalLocationHref_earlyInit } from "./src/core/earlyInit_rootRelativeOriginalLocationHref";
        `,
        resolveDir: repo
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: [
        {
            name: "tanstack-start-client-fixture",
            setup(build) {
                const stubs = {
                    react: `
                    export const useState = init => globalThis.hooks.useState(init);
                    export const useReducer = (fn, init) => globalThis.hooks.useReducer(fn, init);
                    export const useEffect = (fn, deps) => globalThis.hooks.useEffect(fn, deps);
                    export const useLayoutEffect = useEffect;
                    export const createElement = (type, props, ...children) => ({ type, props: { ...props, children } });
                `,
                    "@tanstack/react-start": `
                    export const createServerFn = () => ({ handler: () => () => globalThis.fetchServerEnv() });
                    export const createMiddleware = () => ({
                        options: {},
                        client(fn) { this.options.client = fn; return this; },
                        server(fn) { this.options.server = fn; return this; }
                    });
                `,
                    "@tanstack/react-start/server": `
                    export const getRequest = () => { throw new Error("Unexpected server call"); };
                    export const setResponseHeader = () => {};
                    export const setResponseStatus = () => {};
                `,
                    "../core": "export const createOidc = params => globalThis.createCoreOidc(params);",
                    "virtual:oidc-spa/tanstack-start-public-env": `
                    export const publicEnvNames = new Set(globalThis.publicEnvNames);
                    export const toRedactEnvNames = new Set();
                `
                };
                build.onResolve({ filter: /.*/ }, ({ path, importer }) =>
                    Object.hasOwn(stubs, path) &&
                    (path !== "../core" ||
                        importer.endsWith("/react/createUtils.ts") ||
                        importer.endsWith("/tanstack-start-react/createUtils.ts"))
                        ? { path, namespace: "fixture" }
                        : undefined
                );
                build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
                    contents: stubs[path]
                }));
            }
        }
    ]
});

function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const configs = { mode: "real", issuerUri: "https://issuer.test", client: { clientId: "client" } };
const navigation = (cause = "enter") => ({ cause, abortController: new AbortController() });

// Exercise the real adapter and user/mock helpers. Replace only framework hooks,
// server-function transport and the OIDC transport; commit effects explicitly.
function fixture({ browser = true, loggedIn = true, envNames = [] } = {}) {
    const frames = new Map();
    const effects = [];
    let frame, cursor;
    const hooks = {
        useState(initial) {
            const slots = frame,
                index = cursor++;
            slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
            return [
                slots[index].value,
                value => {
                    slots[index].value = value;
                }
            ];
        },
        useReducer(reducer, initial) {
            const slots = frame,
                index = cursor++;
            slots[index] ??= { value: initial };
            return [
                slots[index].value,
                action => {
                    slots[index].value = reducer(slots[index].value, action);
                }
            ];
        },
        useEffect(fn, deps) {
            const index = cursor++,
                previous = frame[index];
            if (
                browser &&
                (!previous || !deps || deps.some((value, i) => value !== previous.deps?.[i]))
            ) {
                frame[index] = { deps };
                effects.push(fn);
            }
        }
    };
    const record = { coreCalls: 0, envCalls: 0, login: [], tokens: [], reloads: 0 };
    const location = new URL("https://app.test/public");
    location.reload = () => record.reloads++;
    const history = { pushState() {}, replaceState() {} };
    const document = {};
    const module = { exports: {} };
    const control = { loggedIn, coreError: undefined, envError: undefined };
    const context = {
        module,
        console,
        URL,
        URLSearchParams,
        setTimeout,
        clearTimeout,
        history,
        hooks,
        process: { env: {} },
        publicEnvNames: envNames,
        fetchServerEnv: async () => {
            record.envCalls++;
            if (control.envError) throw control.envError;
            return {};
        },
        createCoreOidc: async params => {
            record.coreCalls++;
            if (control.coreThrow) throw control.coreThrow;
            if (control.sharedOidc) return control.sharedOidc;
            const common = {
                issuerUri: params.issuerUri,
                clientId: params.clientId,
                validRedirectUri: "https://app.test/openid-callback/"
            };
            if (!control.loggedIn || control.coreError) {
                return {
                    ...common,
                    isUserLoggedIn: false,
                    initializationError: control.coreError,
                    login: async options => {
                        record.login.push(options);
                        return new Promise(() => {});
                    }
                };
            }
            const listeners = new Set();
            return {
                ...common,
                isUserLoggedIn: true,
                startAuthorization: (params = {}) => {
                    record.authorization = params;
                },
                getTokens: async options => {
                    record.tokens.push(options);
                    return { accessToken: "access-token" };
                },
                getAccessToken: async options => {
                    record.tokens.push(options);
                    return "access-token";
                },
                subscribeToAutoLogoutState: () => ({ unsubscribeFromAutoLogoutState() {} }),
                subscribeToUserChange: next => {
                    listeners.add(next);
                    return { unsubscribeFromUserChange: () => listeners.delete(next) };
                },
                getUser: async () => {
                    let user;
                    try {
                        user = await params.createUser({
                            ...common,
                            idTokenClaims: { sub: "user" },
                            accessToken: "access-token",
                            user_current: undefined
                        });
                    } catch (error) {
                        throw new module.exports.OidcInitializationError({
                            isAuthServerLikelyDown: false,
                            messageOrCause: error
                        });
                    }
                    listeners.forEach(next => next({ user, user_previous: undefined }));
                    return user;
                }
            };
        }
    };
    if (browser)
        Object.assign(context, {
            window: Object.assign(new EventTarget(), {
                location,
                document,
                history,
                setTimeout,
                clearTimeout
            }),
            PopStateEvent: class extends Event {
                constructor(type, { state }) {
                    super(type);
                    this.state = state;
                }
            },
            location,
            document,
            navigator: {}
        });
    runInNewContext(outputFiles[0].text, context);
    if (browser)
        module.exports.setHomeUrlAndValidRedirectUri({
            BASE_URL: "/",
            redirectUriPath: "/openid-callback/"
        });
    module.exports.setRootRelativeOriginalLocationHref_earlyInit({
        rootRelativeOriginalLocationHref: "/public"
    });
    return {
        ...module.exports,
        record,
        control,
        window: context.window,
        history,
        createReactUtils(runtimeConfigs = { ...configs, ...configs.client }) {
            return module.exports.reactSpa
                .withUser(() => ({}))
                .withRuntimeConfigs(runtimeConfigs)
                .createUtils();
        },
        createUtils(createClientUser = () => ({ displayName: "Alice" }), runtimeConfigs = configs) {
            return module.exports.oidcSpa
                .withClientUser(createClientUser)
                .withRuntimeConfigs(runtimeConfigs)
                .createUtils();
        },
        render(component, props) {
            if (!frames.has(component)) frames.set(component, []);
            frame = frames.get(component);
            cursor = 0;
            return component(props);
        },
        commit() {
            effects.splice(0).forEach(effect => effect());
        }
    };
}

function assertFailedInitialization(state, error) {
    assert.equal(state.isOidcReady, false);
    assert.equal(state.isUserLoggedIn, undefined);
    assert.equal(state.initializationError, error);
    assert.equal(state.issuerUri, undefined);
    assert.equal(state.clientId, undefined);
    assert.equal(state.validRedirectUri, undefined);
}

for (const clientOnly of [false, true]) {
    test(`react: server rendering stays pending without initializing auth, clientOnly=${clientOnly}`, () => {
        const f = fixture({ browser: false });
        const builder = clientOnly ? f.reactSpa.withClientOnly() : f.reactSpa;
        let configCalls = 0;
        const utils = builder
            .withUser(() => ({}))
            .withRuntimeConfigs(() => {
                configCalls++;
                throw new Error("Runtime configuration must not be read on the server");
            })
            .createUtils();
        const state = f.render(utils.useOidc);
        assert.equal(state.isOidcReady, false);
        assert.equal(state.initializationError, undefined);
        assert.throws(() => state.suspensePromise, /requires \.withClientOnly\(\).*browser/);
        f.commit();
        assert.equal(configCalls, 0);
        assert.equal(f.record.coreCalls, 0);
    });
}

test("react: default mode preserves the pending hydration render even when auth is ready", async () => {
    const f = fixture({ loggedIn: false });
    const utils = f.reactSpa
        .withUser(() => ({}))
        .withRuntimeConfigs({ mode: "real", issuerUri: "https://issuer.test", clientId: "client" })
        .createUtils();
    await utils.getOidc();
    const state = f.render(utils.useOidc);
    assert.equal(state.isOidcReady, false);
    assert.equal(state.initializationError, undefined);
    assert.throws(() => state.suspensePromise, /requires \.withClientOnly\(\)/);
    assert.equal(Object.keys(state).includes("suspensePromise"), false);
    f.commit();
    assert.equal(f.render(utils.useOidc).isOidcReady, true);
});

test("react: client-only mode exposes initialized auth without waiting for a mount effect", async () => {
    const f = fixture({ loggedIn: false });
    const utils = f.reactSpa
        .withClientOnly()
        .withUser(() => ({}))
        .withRuntimeConfigs({ mode: "real", issuerUri: "https://issuer.test", clientId: "client" })
        .createUtils();
    await utils.getOidc();
    const state = f.render(utils.useOidc);
    assert.equal(state.isOidcReady, true);
    assert.equal(state.isUserLoggedIn, false);
});

test("react: client-only Suspense initializes auth without committing the suspended render", async () => {
    const f = fixture({ loggedIn: false });
    const utils = f.reactSpa
        .withClientOnly()
        .withUser(() => ({}))
        .withRuntimeConfigs({ mode: "real", issuerUri: "https://issuer.test", clientId: "client" })
        .createUtils();
    const state = f.render(utils.useOidc);
    assert.equal(state.isOidcReady, false);
    assert.equal(f.record.coreCalls, 0);
    await state.suspensePromise;
    assert.equal(f.record.coreCalls, 1);
    assert.equal(f.render(utils.useOidc).isOidcReady, true);
});

for (const asynchronous of [false, true]) {
    test(`configuration errors reach navigation boundaries, async=${asynchronous}`, async () => {
        const f = fixture();
        const cause = new Error("Configuration unavailable");
        const getter = () => {
            throw cause;
        };
        const utils = f.createUtils(undefined, asynchronous ? async () => getter() : getter);
        const oidc = await utils.getOidc();
        const error = oidc.initializationError;
        assert(error instanceof f.OidcInitializationError);
        assert.equal(error.cause.cause, cause);
        assert.equal(oidc.isUserLoggedIn, false);
        assert.equal(oidc.issuerUri, "https://not-resolved-yet");
        assert.equal(oidc.clientId, "not-resolved-yet");
        assert.equal(oidc.validRedirectUri, "https://app.test/openid-callback/");
        assert.equal(await utils.getOidc(), oidc);
        assert.equal(await utils.getOidc({ assert: "user not logged in" }), oidc);
        await assert.rejects(oidc.login({ doesCurrentHrefEnforceLogin: false }), e => e === error);
        await assert.rejects(
            utils.getOidc({ assert: "user logged in" }),
            e => e.name === "Error" && /not currently logged in/.test(e.message)
        );
        await assert.rejects(
            utils.enforceLogin(navigation("preload")),
            e => e !== error && /Skipping preload/.test(e.message)
        );
        await assert.rejects(utils.enforceLogin(navigation()), e => e === error);
        assert.equal(f.record.login.length, 0);
        assert.equal(f.record.coreCalls, 0);
        const initialState = f.render(utils.useOidc);
        assert.equal(initialState.isOidcReady, false);
        assert.equal(initialState.initializationError, undefined);
        f.commit();
        assertFailedInitialization(f.render(utils.useOidc), error);
        assert.throws(
            () => f.render(utils.useOidc, { assert: "user logged in" }),
            e => e.name === "Error" && /before the auth state/.test(e.message)
        );
    });
}

function reactRouterArgs(href, signal) {
    const url = new URL(href, "https://app.test");
    const request = new Request(url.href.split("#")[0], { signal });
    return { request, url };
}

for (const adapter of ["react", "tanstack-start"]) {
    const createUtils = (f, runtimeConfigs) =>
        adapter === "react"
            ? f.createReactUtils(runtimeConfigs)
            : f.createUtils(undefined, runtimeConfigs);
    const enforceLogin = utils =>
        adapter === "react"
            ? utils.enforceLogin(reactRouterArgs("/private"), async () => {})
            : utils.enforceLogin(navigation());

    test(`${adapter}: useAutoLogout updates the destination without resubscribing on each tick`, async () => {
        const f = fixture();
        let subscriptions = 0;
        let notify, params;
        f.control.sharedOidc = {
            ...(await createUtils(f, { mode: "mock" }).getOidc()),
            setAutoLogoutParams: options => (params = options),
            subscribeToAutoLogoutState: next => {
                subscriptions++;
                notify = next;
                return { unsubscribeFromAutoLogoutState() {} };
            }
        };
        const { useOidc, useAutoLogout } = createUtils(f);
        f.render(useOidc);
        f.commit();
        await tick();
        assert.equal(subscriptions, 0);

        assert.equal(f.render(useAutoLogout, { returnToUrl: () => "/first" }).shouldDisplayWarning, false);
        f.commit();
        await tick();
        assert.equal(params.returnToUrl(), "/first");
        notify({ shouldDisplayWarning: true, secondsLeftBeforeAutoLogout: 10 });
        const state = f.render(useAutoLogout, { returnToUrl: () => "/second" });
        f.commit();
        await tick();
        assert.equal(state.secondsLeftBeforeAutoLogout, 10);
        assert.equal(params.returnToUrl(), "/second");
        assert.equal(subscriptions, 1);
    });

    test(`${adapter}: a second instance observes the cached user and subsequent updates`, async () => {
        const f = fixture();
        let revision = 0;
        const first = f.createUtils(() => ({ revision: ++revision }), { mode: "mock" });
        const sharedOidc = await first.getOidc();
        const cachedUser = await sharedOidc.getUser();

        f.control.sharedOidc = sharedOidc;
        const second = createUtils(f);
        await enforceLogin(second);
        const render = () => f.render(second.useOidc, { assert: "user logged in" });
        assert.equal(render().user, cachedUser);
        f.commit();
        await sharedOidc.refreshUser();
        assert.equal(render().user.revision, 2);
    });

    test(`${adapter}: authorization uses the pending destination only for React Router`, async () => {
        const f = fixture();
        const utils = createUtils(f, adapter === "react" ? { ...configs, ...configs.client } : configs);
        const oidc = await utils.getOidc();
        const url = adapter === "react" ? "https://app.test/private" : undefined;
        const loader = async () => {
            oidc.startAuthorization();
            assert.equal(f.record.authorization.returnToUrl, url);
            const authorizationParams = { prompt: "login" };
            oidc.startAuthorization({ authorizationParams, returnToUrl: "/explicit" });
            assert.equal(f.record.authorization.returnToUrl, "/explicit");
            assert.equal(f.record.authorization.authorizationParams, authorizationParams);
            await oidc.getAccessToken({ scopes: ["resource:api"] });
            assert.equal(f.record.tokens.at(-1).returnToUrl, url);
            await oidc.getTokens({ returnToUrl: "/explicit" });
            assert.equal(f.record.tokens.at(-1).returnToUrl, "/explicit");
        };
        if (adapter === "react") {
            await utils.enforceLogin(reactRouterArgs(url), loader);
        } else {
            const { pushState, replaceState } = f.history;
            await enforceLogin(utils);
            await loader();
            assert.equal(f.history.pushState, pushState);
            assert.equal(f.history.replaceState, replaceState);
        }
        oidc.startAuthorization();
        assert.equal(f.record.authorization.returnToUrl, undefined);
    });

    test(`${adapter}: failed config metadata can be destructured without hiding the error`, async () => {
        const f = fixture();
        const cause = new Error("config unavailable");
        const utils = createUtils(f, () => {
            throw cause;
        });
        const { issuerUri, clientId, validRedirectUri, initializationError } = await utils.getOidc();
        assert.equal(issuerUri, "https://not-resolved-yet");
        assert.equal(clientId, "not-resolved-yet");
        assert.equal(validRedirectUri, "https://app.test/openid-callback/");
        assert.equal(initializationError.cause.cause, cause);
        f.render(utils.useOidc);
        f.commit();
        assertFailedInitialization(f.render(utils.useOidc), initializationError);
        if (adapter === "react") {
            const Protected = utils.withLoginEnforced({ component() {} });
            assert.equal(f.render(Protected), null);
            f.commit();
            assert.equal(f.render(Protected).props.role, "alert");
        }
        await assert.rejects(enforceLogin(utils), error => error === initializationError);
    });

    for (const issuerUri of ["/realms/demo/", "https://auth.test/realms/demo/"]) {
        test(`${adapter}: preserve configured metadata after client failure: ${issuerUri}`, async () => {
            const f = fixture();
            const error = new f.OidcInitializationError({
                isAuthServerLikelyDown: false,
                messageOrCause: "client failed"
            });
            f.control.coreThrow = error;
            const config =
                adapter === "react"
                    ? { mode: "real", issuerUri, clientId: "configured-client" }
                    : { mode: "real", issuerUri, client: { clientId: "configured-client" } };
            const utils = createUtils(f, config);
            const oidc = await utils.getOidc();
            assert.equal(oidc.initializationError, error);
            assert.equal(oidc.clientId, "configured-client");
            assert.equal(oidc.validRedirectUri, "https://app.test/openid-callback/");
            assert.equal(
                oidc.issuerUri,
                issuerUri.startsWith("/")
                    ? "https://app.test/realms/demo"
                    : "https://auth.test/realms/demo"
            );
            assert.equal(f.render(utils.useOidc).isOidcReady, false);
            f.commit();
            assertFailedInitialization(f.render(utils.useOidc), error);
            await assert.rejects(
                utils.getOidc({ assert: "user logged in" }),
                e => e.name === "Error" && /not currently logged in/.test(e.message)
            );
            await assert.rejects(enforceLogin(utils), e => e === error);
        });
    }
}

for (const [browserPath, routerPath] of [
    ["/private#security", "/private#security"],
    ["/private?q=two%20words#security", "/private?q=two+words#security"],
    ["/private?flag", "/private?flag="]
]) {
    test(`react: a direct visit to ${browserPath} keeps the full browser URL for login`, async () => {
        const f = fixture({ loggedIn: false });
        const { enforceLogin } = f.createReactUtils();
        f.window.location.href = "https://app.test" + browserPath;
        const args = reactRouterArgs(routerPath);

        void enforceLogin(args, async () => assert.fail("Protected loader ran before login"));
        await tick();
        assert.equal(f.record.login[0].doesCurrentHrefEnforceLogin, true);
        assert.equal(f.record.login[0].returnToUrl, undefined);
    });
}

test("react: middleware distinguishes a literal plus from a space in the query", async () => {
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    f.window.location.href = "https://app.test/private?q=two%20words";
    await enforceLogin(reactRouterArgs("/private?q=two%2Bwords"), async () => {
        oidc.startAuthorization();
        assert.equal(f.record.authorization.returnToUrl, "https://app.test/private?q=two%2Bwords");
    });
});

test("react: middleware distinguishes a new fragment on the current page", async () => {
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    f.window.location.href = "https://app.test/private#profile";
    await enforceLogin(reactRouterArgs("/private#security"), async () => {
        oidc.startAuthorization();
        assert.equal(f.record.authorization.returnToUrl, "https://app.test/private#security");
    });
});

test("react: Back from step-up cancels the pending React Router loader and clears its destination", async t => {
    const { createBrowserRouter } = await import("react-router");
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    const { window, history } = f;
    history.state = { idx: 1 };
    const { pushState, replaceState } = history;
    const router = createBrowserRouter(
        [
            { path: "/public" },
            {
                path: "/private",
                middleware: [enforceLogin],
                loader() {
                    oidc.startAuthorization();
                    return new Promise(() => {});
                }
            }
        ],
        { window, hydrationData: {} }
    );
    t.after(() => router.dispose());
    const restore = () =>
        window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    let pops = 0;
    window.addEventListener("popstate", () => pops++);
    void router.navigate("/private?tab=profile#security");
    await tick();
    assert.equal(f.record.authorization.returnToUrl, "https://app.test/private?tab=profile#security");
    assert.equal(history.pushState, pushState);
    assert.equal(history.replaceState, replaceState);
    assert.equal(router.state.navigation.state, "loading");
    restore();
    await tick();
    assert.equal(router.state.navigation.state, "idle");
    assert.equal(router.state.location.pathname, "/public");
    oidc.startAuthorization();
    assert.equal(f.record.authorization.returnToUrl, undefined);
    restore();
    assert.equal(pops, 1);
});

test("react: abort and late middleware completion cannot clear a newer navigation", async () => {
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    const first = deferred();
    const controller = new AbortController();
    const args = reactRouterArgs("/first#section", controller.signal);
    const pending = enforceLogin(args, () => first.promise);
    await tick();
    await oidc.getAccessToken();
    assert.equal(f.record.tokens.at(-1).returnToUrl, args.url.href);
    controller.abort();
    oidc.startAuthorization();
    assert.equal(f.record.authorization.returnToUrl, undefined);

    const second = reactRouterArgs("/second");
    await assert.rejects(
        enforceLogin(second, async () => {
            first.resolve();
            await pending;
            oidc.startAuthorization();
            assert.equal(f.record.authorization.returnToUrl, second.url.href);
            throw new Error("loader failed");
        }),
        /loader failed/
    );
    oidc.startAuthorization();
    assert.equal(f.record.authorization.returnToUrl, undefined);
});

test("react: a logged-out fetcher cannot initiate login or run the protected loader", async () => {
    const f = fixture({ loggedIn: false });
    const { enforceLogin } = f.createReactUtils();
    const args = { ...reactRouterArgs("/resource"), unstable_initiator: "fetcher" };
    await assert.rejects(
        enforceLogin(args, async () => assert.fail("Protected loader ran before login")),
        /fetcher cannot initiate login/
    );
    assert.equal(f.record.login.length, 0);
});

test("react: fetcher requests do not set a pending destination", async () => {
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    const args = reactRouterArgs("/resource");
    const check = async () => {
        oidc.startAuthorization();
        assert.equal(f.record.authorization.returnToUrl, undefined);
    };
    await enforceLogin({ ...args, unstable_initiator: "fetcher" }, check);
    await enforceLogin({ ...args, initiator: "fetcher" }, check);
});

test("react: a concurrent fetcher leaves the pending navigation intact", async () => {
    const f = fixture();
    const { getOidc, enforceLogin } = f.createReactUtils();
    const oidc = await getOidc();
    const args = reactRouterArgs("/private");
    const fetcher = { ...reactRouterArgs("/resource"), initiator: "fetcher" };
    await enforceLogin(args, async () => {
        await enforceLogin(fetcher, async () => {
            await oidc.getAccessToken({ scopes: ["resource:api"] });
        });
        oidc.startAuthorization();
        assert.equal(f.record.authorization.returnToUrl, args.url.href);
    });
});

for (const adapter of ["react", "tanstack-start"]) {
    test(`${adapter}: a TanStack preload alone does not initialize authentication`, async () => {
        const f = fixture({ loggedIn: false });
        const { enforceLogin } = adapter === "react" ? f.createReactUtils() : f.createUtils();
        await assert.rejects(enforceLogin(navigation("preload")), /Skipping preload/);
        await tick();
        assert.equal(f.record.coreCalls, 0);
    });

    test(`${adapter}: TanStack skips protected preloads and commits the destination before loading`, async () => {
        const f = fixture();
        const { getOidc, enforceLogin } = adapter === "react" ? f.createReactUtils() : f.createUtils();
        const oidc = await getOidc();
        const { window, history } = f;
        history.pushState = history.replaceState = (state, _, url) => {
            history.state = state;
            if (url) window.location.href = new URL(url, window.location).href;
        };

        // Exercise the browser build and its real history scheduling inside the fixture.
        const { outputFiles } = await build({
            stdin: {
                contents:
                    'export { createRouter, createRootRoute, createRoute } from "@tanstack/react-router"',
                resolveDir: repo
            },
            bundle: true,
            platform: "browser",
            define: { "process.env.NODE_ENV": '"production"' },
            format: "cjs",
            write: false
        });
        const module = { exports: {} };
        runInNewContext(outputFiles[0].text, {
            module,
            window,
            self: window,
            document: window.document,
            URL,
            URLSearchParams,
            AbortController,
            Response,
            setTimeout,
            clearTimeout,
            queueMicrotask,
            console
        });
        const { createRouter, createRootRoute, createRoute } = module.exports;
        const root = createRootRoute();
        const observed = [];
        const route = createRoute({
            getParentRoute: () => root,
            path: "/private",
            beforeLoad: enforceLogin,
            loader({ cause }) {
                oidc.startAuthorization();
                observed.push([cause, window.location.pathname, f.record.authorization.returnToUrl]);
                return null;
            }
        });
        const router = createRouter({
            routeTree: root.addChildren([route]),
            defaultPreloadStaleTime: 0
        });
        router.history.subscribe(router.load);
        await router.preloadRoute({ to: "/private" });
        assert.deepEqual(observed, []);
        await router.navigate({ to: "/private" });
        assert.deepEqual(observed, [["enter", "/private", undefined]]);
    });
}

test("failure to retrieve server environment settles client initialization", async () => {
    const f = fixture({ envNames: ["ISSUER"] });
    const cause = new Error("Server function unavailable");
    f.control.envError = cause;
    let getterCalls = 0;
    const utils = f.createUtils(undefined, () => {
        getterCalls++;
        return configs;
    });
    const error = (await utils.getOidc()).initializationError;
    assert(error instanceof f.OidcInitializationError);
    assert.equal(error.cause.cause, cause);
    await assert.rejects(utils.enforceLogin(navigation()), e => e === error);
    assert.equal(getterCalls, 0);
    assert.equal(f.record.envCalls, 1);
});

test("authorization errors are surfaced without starting another login", async () => {
    const f = fixture();
    const error = new f.OidcInitializationError({
        authResponse: { error: "access_denied", error_description: "Consent refused" }
    });
    f.control.coreError = error;
    const utils = f.createUtils();
    await assert.rejects(utils.enforceLogin(navigation()), e => e === error);
    assert.equal((await utils.getOidc()).initializationError, error);
    f.render(utils.useOidc);
    f.commit();
    const state = f.render(utils.useOidc);
    assert.equal(state.isOidcReady, true);
    assert.equal(state.isUserLoggedIn, false);
    assert.equal(state.initializationError, error);
    assert.equal(typeof state.login, "function");
    assert.equal(f.record.login.length, 0);
});

test("tanstack-start: login uses the current browser URL after navigation", async () => {
    const f = fixture({ loggedIn: false });
    const utils = f.createUtils();
    await assert.rejects(utils.enforceLogin(navigation("preload")), /Skipping preload/);
    assert.equal(f.record.login.length, 0);
    f.window.location.href = "https://app.test/private?tab=profile#details";
    void utils.enforceLogin(navigation());
    await tick();
    assert.equal(f.record.login.length, 1);
    assert.equal(f.record.login[0].returnToUrl, undefined);
    assert.equal(f.record.login[0].doesCurrentHrefEnforceLogin, true);
});

test("tanstack-start: aborting before initialization completes prevents login", async () => {
    const f = fixture({ loggedIn: false });
    const utils = f.createUtils();
    const args = navigation();
    const guard = utils.enforceLogin(args);
    args.abortController.abort();
    await assert.rejects(guard, error => error === args.abortController.signal.reason);
    assert.equal(f.record.login.length, 0);
});

test("tanstack-start: guard checks cancellation after user construction", async () => {
    const f = fixture();
    const user = deferred();
    const utils = f.createUtils(() => user.promise);
    const args = navigation();
    const guard = utils.enforceLogin(args);
    await tick();
    args.abortController.abort();
    user.resolve({ displayName: "Alice" });
    await assert.rejects(guard, error => error === args.abortController.signal.reason);
});

for (const href of ["/public", "/private?tab=profile#details"]) {
    test(`page protection waits for user construction and preserves imperative token access: ${href}`, async () => {
        const f = fixture();
        f.window.location.href = new URL(href, f.window.location).href;
        const user = deferred();
        const utils = f.createUtils(async () => {
            const oidc = await utils.getOidc({ assert: "user logged in" });
            assert.equal(await oidc.getAccessToken({ scopes: ["email"] }), "access-token");
            return user.promise;
        });
        let activated = false;
        const guard = utils.enforceLogin(navigation()).then(() => {
            activated = true;
        });
        const oidc = await utils.getOidc({ assert: "user logged in" });
        await tick();
        assert.equal(activated, false);
        await oidc.getTokens({ scopes: ["email"] });
        assert.equal(f.record.tokens[0].returnToUrl, undefined);
        assert.equal(f.record.tokens.at(-1).returnToUrl, undefined);
        user.resolve({ displayName: "Alice" });
        await guard;
        assert.equal(activated, true);
        assert.equal(f.render(utils.useOidc).isOidcReady, false);
        f.commit();
        const state = f.render(utils.useOidc);
        assert.equal(state.isOidcReady, true);
        assert.equal(state.user.displayName, "Alice");
    });

    test(`user-construction errors reach page protection while tokens remain usable: ${href}`, async () => {
        const f = fixture();
        f.window.location.href = new URL(href, f.window.location).href;
        const user = deferred();
        const utils = f.createUtils(() => user.promise);
        let failure;
        const guard = assert.rejects(utils.enforceLogin(navigation()), error => {
            failure = error;
            return error instanceof f.OidcInitializationError;
        });
        const oidc = await utils.getOidc({ assert: "user logged in" });
        await tick();
        assert.equal(f.render(utils.useOidc).isOidcReady, false);
        f.commit();
        assert.equal(f.render(utils.useOidc).isOidcReady, false);
        user.reject(new Error("Profile unavailable"));
        await guard;
        assertFailedInitialization(f.render(utils.useOidc), failure);
        assert.throws(
            () => f.render(utils.useOidc, { assert: "user logged in" }),
            e => e.name === "Error" && /before the auth state/.test(e.message)
        );
        await assert.rejects(utils.enforceLogin(navigation()), e => e === failure);
        assert.equal(await oidc.getAccessToken(), "access-token");
        assert.equal(f.record.login.length, 0);
        assert.equal(f.record.reloads, 0);
    });
}

test("SSR keeps authentication pending and rejects the client-only login guard", async () => {
    const f = fixture({ browser: false });
    const utils = f.createUtils();
    assert.equal(f.render(utils.useOidc).isOidcReady, false);
    f.commit();
    await tick();
    assert.equal(f.record.coreCalls, 0);
    assert.equal(f.record.envCalls, 0);
    await assert.rejects(utils.getOidc(), /can't be used on the server/);
    await assert.rejects(utils.enforceLogin(navigation()), /cannot be used on the server.*ssr: false/);
});

test("mock mode uses the unified API without automatic login", async () => {
    const f = fixture();
    let isMock;
    const utils = f.createUtils(
        params => {
            isMock = params.isMock;
            return { displayName: "Mock user" };
        },
        { mode: "mock" }
    );
    assert.equal("withAutoLogin" in f.oidcSpa, false);
    assert.equal(typeof utils.enforceLogin, "function");
    await utils.enforceLogin(navigation());
    assert.equal(isMock, true);
    assert.equal(f.record.coreCalls, 0);
});
