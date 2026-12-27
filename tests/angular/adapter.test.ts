import "@angular/compiler";
import { test, afterEach } from "node:test";
import { once } from "node:events";
import { Worker, workerData } from "node:worker_threads";
import assert from "node:assert/strict";
import {
    APP_ID,
    APP_BOOTSTRAP_LISTENER,
    ApplicationInitStatus,
    computed,
    createEnvironmentInjector,
    EnvironmentInjector,
    ErrorHandler,
    inject,
    InjectionToken,
    Injector,
    PLATFORM_ID,
    provideZonelessChangeDetection,
    runInInjectionContext,
    TransferState,
    ɵINJECTOR_SCOPE,
    ɵConsole,
    ɵChangeDetectionScheduler,
    type EnvironmentProviders,
    type Provider
} from "@angular/core";
import { DOCUMENT, Location as AngularLocation } from "@angular/common";
import { provideLocationMocks } from "@angular/common/testing";
import {
    HttpClient,
    HttpContext,
    HttpContextToken,
    HttpErrorResponse,
    provideHttpClient,
    withInterceptors,
    type HttpRequest
} from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import {
    NavigationCancel,
    NavigationCancellationCode,
    NavigationEnd,
    NavigationError,
    NavigationSkipped,
    provideRouter,
    RedirectCommand,
    Router,
    withNavigationErrorHandler,
    withRouterConfig,
    type ActivatedRouteSnapshot,
    type RouterStateSnapshot
} from "@angular/router";
import { firstValueFrom, Subject } from "rxjs";
import { location, document } from "./browser";
import { oidcSpa, type Oidc_angular } from "../../src/angular";
import { OidcInitializationError } from "../../src/core/OidcInitializationError";
import { setHomeUrlAndValidRedirectUri } from "../../src/core/earlyInit_homeUrlAndValidRedirectUri";
import { setRootRelativeOriginalLocationHref_earlyInit } from "../../src/core/earlyInit_rootRelativeOriginalLocationHref";
import { resetCore } from "./core";

if (workerData?.ssr) {
    const utils = oidcSpa
        .withUser(() => undefined)
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    await assert.rejects(utils.getOidc(), /can't be used on the server/);
    process.exit(0);
}

setHomeUrlAndValidRedirectUri({ BASE_URL: "/base/", redirectUriPath: "/openid-callback/" });
setRootRelativeOriginalLocationHref_earlyInit({ rootRelativeOriginalLocationHref: "/base/" });
const OPTIONAL = new HttpContextToken(() => false);
const REQUIRED = new HttpContextToken(() => false);
const INJECTED_NAME = new InjectionToken<string>("name");
const API = new InjectionToken("UserApi", {
    factory: () => {
        const http = inject(HttpClient);
        return {
            getUser: () =>
                http.get<{ displayName: string }>("/api/user", {
                    context: new HttpContext().set(OPTIONAL, true)
                })
        };
    }
});
const params = { mode: "real" as const, issuerUri: "https://issuer.test", clientId: "client" };
const injectors: EnvironmentInjector[] = [];
function app(providers: (Provider | EnvironmentProviders)[]) {
    const injector = createEnvironmentInjector(
        [
            { provide: ɵINJECTOR_SCOPE, useValue: "root" },
            provideZonelessChangeDetection(),
            { provide: ɵConsole, useValue: console },
            ErrorHandler,
            { provide: ɵChangeDetectionScheduler, useValue: { notify() {} } },
            { provide: PLATFORM_ID, useValue: "browser" },
            { provide: DOCUMENT, useValue: document },
            { provide: INJECTED_NAME, useValue: "injected" },
            ...providers
        ],
        Injector.NULL as EnvironmentInjector
    );
    injectors.push(injector);
    const initialization = injector.get(ApplicationInitStatus);
    (initialization as ApplicationInitStatus & { runInitializers(): void }).runInitializers();
    return { injector, initialization };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const anonymousFactory = () => undefined;
const causeOf = (error: Error): unknown => (error as Error & { cause: unknown }).cause;
const mockClaims = (name: string) => ({
    iss: "https://issuer.test",
    sub: "mock-user",
    aud: "client",
    exp: 9999999999,
    iat: 1,
    name
});
const route = {} as ActivatedRouteSnapshot;
const routerState = (url: string) => ({ url } as RouterStateSnapshot);
afterEach(() => {
    injectors.splice(0).forEach(injector => {
        if (!injector.destroyed) injector.destroy();
    });
});
function predicate(oidc: Oidc_angular<unknown>, req: HttpRequest<unknown>) {
    if (req.context.get(REQUIRED)) return true;
    if (req.context.get(OPTIONAL)) return oidc.isUserLoggedIn === true;
    return false;
}

// Run fatal initialization failures in isolation so node:test can observe the crash.
if (workerData?.failureStage) {
    const core = resetCore();
    if (workerData.failureStage === "client") {
        core.error = new Error("unexpected core failure");
    } else {
        const createOidc = core.createOidc;
        core.createOidc = async params => {
            const oidc = await createOidc(params);
            assert.ok(oidc.isUserLoggedIn);
            if (workerData.failureStage === "user") {
                oidc.getUser = async () => {
                    throw new Error("unexpected getUser failure");
                };
            } else {
                oidc.subscribeToAutoLogoutState = () => {
                    throw new Error("unexpected subscription failure");
                };
            }
            return oidc;
        };
    }
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([utils.provideOidc()]);
    runInInjectionContext(injector, () => utils.injectAutoLogout());
    core.ready.resolve();
    await tick();
    process.exit(0);
}

for (const [failureStage, expected] of [
    ["client", /unexpected core failure/],
    ["user", /Wrong assert: "\d+"/],
    ["subscription", /unexpected subscription failure/]
] as const) {
    test(`unexpected ${failureStage} errors are fatal`, async () => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { failureStage } });
        await assert.rejects(once(worker, "exit"), expected);
    });
}

test(`injectable user lifecycle with authenticated HttpClient`, { timeout: 3000 }, async t => {
    const core = resetCore();
    let builds = 0;
    const previousUsers: unknown[] = [];
    const base = oidcSpa.withUser<{ displayName: string }>(
        async ({ isMock, idTokenClaims, user_current }) => {
            assert.equal(isMock, false);
            assert.equal(typeof idTokenClaims.name, "string");
            const api = inject(API);
            const suffix = inject(INJECTED_NAME);
            builds++;
            previousUsers.push(user_current);
            const user = await firstValueFrom(api.getUser());
            return { displayName: `${user.displayName} ${suffix}` };
        }
    );
    const utils = base
        .withRuntimeConfigs(() =>
            firstValueFrom(inject(HttpClient).get<typeof params>("/oidc-config.json"))
        )
        .createUtils();
    const { injector, initialization } = app([
        provideHttpClient(
            withInterceptors([
                utils.createOidcInterceptor({
                    shouldInjectAccessToken: req => predicate(utils.injectOidc(), req)
                })
            ])
        ),
        provideHttpClientTesting(),
        utils.provideOidc()
    ]);
    const http = injector.get(HttpTestingController);
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    const readOidc = () => oidc;
    assert.equal(readOidc().user, undefined);
    assert.equal(readOidc().isOidcReady, false);
    assert.equal(readOidc().isUserLoggedIn, undefined);
    const config = http.expectOne("/oidc-config.json");
    assert.equal(config.request.headers.has("Authorization"), false);
    config.flush(params);
    await tick();
    assert.equal(initialization.done, true);
    core.ready.resolve();
    await tick();
    assert.equal(readOidc().isOidcReady, false);
    assert.equal(readOidc().isUserLoggedIn, undefined);
    assert.equal(initialization.done, true);
    assert.equal(core.autoLogoutListeners.size, 0);
    const request = http.expectOne("/api/user");
    assert.equal(core.renewals, 0, "initialization must use the tokens just issued");
    assert.equal(request.request.headers.get("Authorization"), "Bearer access-token-1");
    request.flush({ displayName: "Alice" });
    await tick();
    await initialization.donePromise;
    await tick();
    const imperative = await utils.getOidc({ assert: "user logged in" });
    assert.equal(await imperative.getUser(), oidc.user!());
    const seen: string[] = [];
    imperative.subscribeToUserChange(({ user }) => seen.push(user.displayName));
    const rotations: string[] = [];
    imperative.subscribeToTokensChange(({ accessToken }) => rotations.push(accessToken));
    core.rotate();
    await tick();
    assert.equal(builds, 1);
    http.expectNone("/api/user");
    assert.equal(rotations.length, 1);
    core.rotate("Alicia");
    await tick();
    http.expectOne("/api/user").flush({ displayName: "Alicia" });
    await tick();
    assert.equal(oidc.user!().displayName, "Alicia injected");
    const refreshed = oidc.refreshUser!();
    await tick();
    http.expectOne("/api/user").flush({ displayName: "Bob" });
    assert.equal(await refreshed, undefined);
    assert.equal(oidc.user!().displayName, "Bob injected");
    assert.deepEqual(previousUsers, [
        undefined,
        { displayName: "Alice injected" },
        { displayName: "Alicia injected" }
    ]);
    assert.deepEqual(seen, ["Alicia injected", "Bob injected"]);
    const log = t.mock.method(console, "error", () => {});
    const failed = oidc.refreshUser!();
    await tick();
    http.expectOne("/api/user").flush("unavailable", {
        status: 503,
        statusText: "Unavailable"
    });
    await assert.rejects(failed);
    assert.equal(oidc.user!().displayName, "Bob injected");
    assert.equal(log.mock.calls.length, 1);
    http.verify();
    injector.destroy();
    assert.equal(core.tokenListeners.size, 0);
    assert.equal(core.autoLogoutListeners.size, 0);
    assert.equal(core.userSubscriptions, 0);
});

test("injectAutoLogout subscribes for the lifetime of the calling injector", async () => {
    const core = resetCore();
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([utils.provideOidc()]);
    const overlay = createEnvironmentInjector([], injector);
    const options = { warnUserSecondsBeforeAutoLogout: 12, returnToUrl: () => "/expired" };
    const autoLogoutState = runInInjectionContext(overlay, () => utils.injectAutoLogout(options));
    assert.deepEqual(autoLogoutState(), { shouldDisplayWarning: false });
    core.ready.resolve();
    await tick();
    assert.equal(core.autoLogoutParams, options);
    assert.equal(core.autoLogoutListeners.size, 1);
    const warning = {
        shouldDisplayWarning: true as const,
        secondsLeftBeforeAutoLogout: 0,
        resetAutoLogoutCountdown() {}
    };
    core.emitAutoLogout(warning);
    assert.equal(autoLogoutState(), warning);
    core.emitAutoLogout({ shouldDisplayWarning: false });
    assert.deepEqual(autoLogoutState(), { shouldDisplayWarning: false });
    overlay.destroy();
    assert.equal(core.autoLogoutListeners.size, 0);
    assert.equal(core.autoLogoutParams, options);
});

test("destroying the overlay before initialization skips auto-logout setup", async () => {
    const core = resetCore();
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([utils.provideOidc()]);
    const overlay = createEnvironmentInjector([], injector);
    runInInjectionContext(overlay, () => utils.injectAutoLogout());
    overlay.destroy();
    core.ready.resolve();
    await tick();
    assert.equal(core.autoLogoutParams, undefined);
    assert.equal(core.autoLogoutListeners.size, 0);
});

test("injectAutoLogout stays inactive when logged out", async () => {
    const core = resetCore();
    core.loggedIn = false;
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([utils.provideOidc()]);
    const autoLogoutState = runInInjectionContext(injector, () => utils.injectAutoLogout());
    core.ready.resolve();
    await tick();
    assert.equal(autoLogoutState().shouldDisplayWarning, false);
    assert.equal(core.autoLogoutParams, undefined);
    assert.equal(core.autoLogoutListeners.size, 0);
});

test("optional and required requests go through without a token when the user is logged out", async () => {
    const core = resetCore();
    core.loggedIn = false;
    let evaluations = 0;
    const predicateError = new Error("broken predicate");
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([
        utils.provideOidc(),
        provideHttpClient(
            withInterceptors([
                utils.createOidcInterceptor({
                    shouldInjectAccessToken: req => {
                        if (req.url === "/broken") throw predicateError;
                        evaluations++;
                        return predicate(utils.injectOidc(), req);
                    }
                })
            ])
        ),
        provideHttpClientTesting()
    ]);
    const http = injector.get(HttpClient);
    const testing = injector.get(HttpTestingController);
    await assert.rejects(firstValueFrom(http.get("/broken")), error => error === predicateError);
    const response = firstValueFrom(
        http.get("/optional", { context: new HttpContext().set(OPTIONAL, true) })
    );
    testing.expectNone("/optional");
    assert.equal(evaluations, 1);
    core.ready.resolve();
    await tick();
    assert.equal(evaluations, 1);
    const request = testing.expectOne("/optional");
    assert.equal(request.request.headers.has("Authorization"), false);
    request.flush("public");
    await response;
    const required = firstValueFrom(
        http.get("/required", { context: new HttpContext().set(REQUIRED, true) })
    );
    await tick();
    const requiredRequest = testing.expectOne("/required");
    assert.equal(requiredRequest.request.headers.has("Authorization"), false);
    requiredRequest.flush("unauthorized", { status: 401, statusText: "Unauthorized" });
    await assert.rejects(required, (error: { status?: number }) => error.status === 401);
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    assert.equal(oidc.user, undefined);
    testing.verify();
});

for (const failure of ["configs", "core", "callback", "token"] as const) {
    test(`the interceptor preserves the HTTP error after a ${failure} failure`, async () => {
        const core = resetCore();
        const initializationError = new OidcInitializationError({
            isAuthServerLikelyDown: true,
            messageOrCause: "issuer unavailable"
        });
        const createOidc = core.createOidc;
        if (failure === "core") {
            core.createOidc = async () => {
                throw initializationError;
            };
        }
        if (failure === "callback") core.error = initializationError;
        if (failure === "token") {
            core.createOidc = async configs => {
                const oidc = await createOidc(configs);
                assert(oidc.isUserLoggedIn);
                oidc.getTokens = async () => {
                    throw initializationError;
                };
                return oidc;
            };
        }
        const utils = oidcSpa
            .withUser(anonymousFactory)
            .withRuntimeConfigs(() => {
                if (failure === "configs") throw initializationError;
                return params;
            })
            .createUtils();
        const errors: unknown[] = [];
        const { injector } = app([
            utils.provideOidc(),
            provideHttpClient(
                withInterceptors([utils.createOidcInterceptor({ shouldInjectAccessToken: () => true })])
            ),
            provideHttpClientTesting(),
            { provide: ErrorHandler, useValue: { handleError: (error: unknown) => errors.push(error) } }
        ]);
        const response = firstValueFrom(
            injector.get(HttpClient).get("/api", { headers: { Authorization: "Existing credential" } })
        );
        const testing = injector.get(HttpTestingController);
        core.ready.resolve();
        await tick();
        const request = testing.expectOne("/api");
        assert.equal(request.request.headers.get("Authorization"), "Existing credential");
        request.flush({ message: "unauthorized" }, { status: 401, statusText: "Unauthorized" });
        await assert.rejects(response, error => {
            assert(error instanceof HttpErrorResponse);
            assert.equal(error.status, 401);
            assert.deepEqual(error.error, { message: "unauthorized" });
            return true;
        });
        assert.deepEqual(errors, []);
        testing.verify();
    });
}

for (const isAsync of [false, true]) {
    test(`runtime config errors settle initialization, async=${isAsync}`, async () => {
        const core = resetCore();
        const cause = new Error("config failed");
        const base = oidcSpa.withUser(anonymousFactory);
        const getter = () => {
            throw cause;
        };
        const utils = base.withRuntimeConfigs(isAsync ? async () => getter() : getter).createUtils();
        const { injector, initialization } = app([utils.provideOidc()]);
        await initialization.donePromise;
        await tick();
        const oidc = runInInjectionContext(injector, () => utils.injectOidc());
        const error = oidc.initializationError;
        assert.ok(error instanceof OidcInitializationError);
        assert.equal(error.isAuthServerLikelyDown, false);
        assert.equal(causeOf(causeOf(error) as Error), cause);
        assert.equal(core.calls, 0);
        assert.equal(oidc.isOidcReady, false);
        assert.equal(oidc.isUserLoggedIn, undefined);
        const imperative = await utils.getOidc();
        assert.equal(imperative.isUserLoggedIn, false);
        assert.equal(imperative.initializationError, error);
        assert.equal(imperative.issuerUri, "https://not-resolved-yet");
        assert.equal(imperative.clientId, "not-resolved-yet");
        assert.equal(imperative.validRedirectUri, "https://app.test/base/openid-callback/");
        assert.equal(await utils.getOidc(), imperative);
        await assert.rejects(utils.getOidc({ assert: "user logged in" }), /not currently logged in/);
        assert.throws(
            () => runInInjectionContext(injector, () => utils.injectOidc({ assert: "user logged in" })),
            /before auth state was established/
        );
        await assert.rejects(
            imperative.login!({ doesCurrentHrefEnforceLogin: false }),
            e => e === error
        );
    });
}

test(`core initialization failures use the UI error path`, async () => {
    const core = resetCore();
    core.error = new OidcInitializationError({
        messageOrCause: "issuer unavailable",
        isAuthServerLikelyDown: true
    });
    const base = oidcSpa.withUser(anonymousFactory);
    const utils = base.withRuntimeConfigs(params).createUtils();
    const { injector, initialization } = app([utils.provideOidc()]);
    core.ready.resolve();
    await initialization.donePromise;
    await tick();
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    assert.equal(oidc.isOidcReady, true);
    assert.equal(oidc.isUserLoggedIn, false);
    assert.equal(oidc.initializationError, core.error);
    assert.equal((await utils.getOidc()).initializationError, core.error);
    await assert.rejects(utils.getOidc({ assert: "user logged in" }), /not currently logged in/);
});

for (const issuerUri of ["/realms/demo/", "https://auth.test/realms/demo/"]) {
    test(`thrown core failures expose metadata and preserve protected-route errors: ${issuerUri}`, async () => {
        const core = resetCore();
        const error = new OidcInitializationError({
            isAuthServerLikelyDown: false,
            messageOrCause: "client initialization failed"
        });
        core.createOidc = async () => {
            throw error;
        };
        const utils = oidcSpa
            .withUser(anonymousFactory)
            .withRuntimeConfigs({ mode: "real", issuerUri, clientId: "configured-client" })
            .createUtils();
        const { injector, initialization } = app([
            utils.provideOidc(),
            {
                provide: Router,
                useValue: { events: new Subject(), currentNavigation: () => ({ id: 1 }) }
            }
        ]);
        await initialization.donePromise;
        await tick();
        const injected = runInInjectionContext(injector, () => utils.injectOidc());
        const imperative = await utils.getOidc();
        assert.equal(injected.isOidcReady, false);
        assert.equal(injected.issuerUri, undefined);
        assert.equal(injected.initializationError, error);
        assert.equal(imperative.initializationError, error);
        assert.equal(
            imperative.issuerUri,
            issuerUri.startsWith("/") ? "https://app.test/realms/demo" : "https://auth.test/realms/demo"
        );
        assert.equal(imperative.clientId, "configured-client");
        assert.equal(imperative.validRedirectUri, "https://app.test/base/openid-callback/");
        await assert.rejects(
            runInInjectionContext(injector, () =>
                utils.enforceLoginGuard(route, routerState("/protected"))
            ),
            e => e === error
        );
    });
}

test(`initial user failure preserves imperative tokens`, async () => {
    const core = resetCore();
    const cause = new Error("profile unavailable");
    const base = oidcSpa.withUser(async () => {
        throw cause;
    });
    const utils = base.withRuntimeConfigs(params).createUtils();
    const { injector, initialization } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events: new Subject(), currentNavigation: () => ({ id: 1 }) } }
    ]);
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    core.ready.resolve();
    await initialization.donePromise;
    await tick();
    const error = oidc.initializationError;
    assert.ok(error instanceof OidcInitializationError);
    assert.equal(error.isAuthServerLikelyDown, false);
    assert.equal(oidc.user, undefined);
    const imperative = await utils.getOidc({ assert: "user logged in" });
    assert.match(await imperative.getAccessToken(), /^access-token-/);
    assert.equal(oidc.isOidcReady, false);
    assert.equal(oidc.isUserLoggedIn, undefined);
    await assert.rejects(
        runInInjectionContext(injector, () => utils.enforceLoginGuard(route, routerState("/protected"))),
        e => e === error
    );
});

test(`mock user factory and runtime token overrides`, async () => {
    const core = resetCore();
    const calls: unknown[] = [];
    const base = oidcSpa.withUser<{ name: unknown; suffix: string }>(
        ({ isMock, idTokenClaims, accessToken, user_current }) => {
            calls.push({ isMock, idTokenClaims, accessToken, user_current });
            return { name: idTokenClaims.name, suffix: inject(INJECTED_NAME) };
        }
    );
    const first = base
        .withRuntimeConfigs({ mode: "mock", idTokenClaims_mock: mockClaims("Alice") })
        .createUtils();
    const second = base
        .withRuntimeConfigs({
            mode: "mock",
            idTokenClaims_mock: mockClaims("Bob"),
            accessToken_mock: "custom",
            refreshToken_mock: "refresh",
            idToken_mock: "id",
            issuerUri_mock: "https://other.test",
            clientId_mock: "other"
        })
        .createUtils();
    const a = app([first.provideOidc()]);
    const b = app([second.provideOidc()]);
    const oidcA = runInInjectionContext(a.injector, () => first.injectOidc());
    const oidcB = runInInjectionContext(b.injector, () => second.injectOidc());
    await Promise.all([first.getOidc(), second.getOidc()]);
    await tick();
    assert.notEqual(oidcA, oidcB);
    assert.deepEqual(oidcA.user!(), { name: "Alice", suffix: "injected" });
    assert.deepEqual(oidcB.user!(), { name: "Bob", suffix: "injected" });
    const imperative = await second.getOidc({ assert: "user logged in" });
    const tokens = await imperative.getTokens();
    assert.deepEqual(await oidcB.getTokens!(), tokens);
    assert.equal(await oidcB.getAccessToken!(), "custom");
    assert.equal(tokens.accessToken, "custom");
    assert.equal(tokens.idToken, "id");
    assert.equal(tokens.refreshToken, "refresh");
    assert.equal(imperative.clientId, "other");
    assert.equal(imperative.issuerUri, "https://other.test");
    await oidcB.refreshUser!();
    assert.equal(calls.length, 3);
    assert.equal(core.calls, 0);
});

test("builder branches are independent and expose one authentication API", async () => {
    const core = resetCore();
    const base = oidcSpa.withUser(() => "Alice");
    const utils = base.withRuntimeConfigs(params).createUtils();
    assert.equal(typeof utils.enforceLoginGuard, "function");
    assert.equal("withNonBlockingRendering" in base, false);
    assert.equal("withAutoLogin" in base, false);
    assert.equal("injectOidcInitializationError" in utils, false);
    const first = app([utils.provideOidc()]);
    assert.equal(first.initialization.done, true);
    core.ready.resolve();
    await first.initialization.donePromise;
    await utils.getOidc();
    await tick();
    assert.ok(core.params);
    assert.equal("autoLogin" in core.params, false);
    assert.equal(
        runInInjectionContext(first.injector, () => utils.injectOidc()).initializationError,
        undefined
    );
    const other = base
        .withRuntimeConfigs({ mode: "mock", isUserInitiallyLoggedIn: false })
        .createUtils();
    assert.equal("injectOidcInitializationError" in other, false);
    const second = app([other.provideOidc()]);
    await second.initialization.donePromise;
    await other.getOidc();
    assert.equal(runInInjectionContext(second.injector, () => other.injectOidc()).isUserLoggedIn, false);
});

test("guard waits for user and supplies the target URL to token requests and authorization", async () => {
    const core = resetCore();
    let resolveUser!: (user: string) => void;
    const utils = oidcSpa
        .withUser(
            () =>
                new Promise<string>(resolve => {
                    resolveUser = resolve;
                })
        )
        .withRuntimeConfigs(params)
        .createUtils();
    const events = new Subject();
    const { injector } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events, currentNavigation: () => ({ id: 1 }) } }
    ]);
    let allowed = false;
    const target = "/nested/protected?tab=profile#details";
    const guard = runInInjectionContext(injector, () =>
        utils.enforceLoginGuard(route, routerState(target))
    );
    void guard.then(() => {
        allowed = true;
    });
    core.ready.resolve();
    await tick();
    assert.equal(allowed, false);
    const imperative = await utils.getOidc({ assert: "user logged in" });
    const expected = "https://app.test/base" + target;
    await imperative.getTokens({ scopes: ["email"] });
    assert.deepEqual(core.tokenRequests.slice(-1)[0], { scopes: ["email"], returnToUrl: expected });
    await imperative.getAccessToken({ authorizationParams: { audience: "api" } });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, expected);
    await imperative.getTokens({ returnToUrl: "/explicit" });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, "/explicit");
    await imperative.getTokens();
    assert.deepEqual(core.tokenRequests.slice(-1)[0], { returnToUrl: expected });
    await imperative.getAccessToken();
    assert.deepEqual(core.tokenRequests.slice(-1)[0], { returnToUrl: expected });
    resolveUser("Alice");
    assert.equal(await guard, true);
    events.next(new NavigationEnd(2, "/other", "/other"));
    void imperative.startAuthorization();
    assert.equal(core.authorizationParams?.returnToUrl, expected);
    const injected = runInInjectionContext(injector, () =>
        utils.injectOidc({ assert: "user logged in" })
    );
    await injected.getTokens({ returnToUrl: "/explicit" });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, "/explicit");
    await injected.getAccessToken({ returnToUrl: "/explicit" });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, "/explicit");
    void injected.startAuthorization();
    assert.equal(core.authorizationParams?.returnToUrl, expected);
    void imperative.startAuthorization({ returnToUrl: "/explicit" });
    assert.equal(core.authorizationParams?.returnToUrl, "/explicit");
    events.next(new NavigationEnd(1, target, target));
    void imperative.startAuthorization();
    assert.equal(core.authorizationParams?.returnToUrl, undefined);
    void injected.startAuthorization();
    assert.equal(core.authorizationParams?.returnToUrl, undefined);
    await injected.getTokens();
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
    await injected.getAccessToken();
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
    await imperative.getTokens({ scopes: ["email"] });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
});

for (const shouldFail of [false, true]) {
    test(`guard waits for user creation when already at the destination, failure=${shouldFail}`, async t => {
        const core = resetCore();
        const previousHref = location.href;
        const target = "/protected?tab=profile#details";
        location.href = "https://app.test/base" + target;
        t.after(() => {
            location.href = previousHref;
        });
        let resolveUser!: (user: string) => void;
        let rejectUser!: (error: Error) => void;
        const utils = oidcSpa
            .withUser(
                () =>
                    new Promise<string>((resolve, reject) => {
                        resolveUser = resolve;
                        rejectUser = reject;
                    })
            )
            .withRuntimeConfigs(params)
            .createUtils();
        const { injector } = app([
            utils.provideOidc(),
            {
                provide: Router,
                useValue: { events: new Subject(), currentNavigation: () => ({ id: 1 }) }
            }
        ]);
        const oidc = runInInjectionContext(injector, () => utils.injectOidc());
        let settled = false;
        const guard = runInInjectionContext(injector, () =>
            utils.enforceLoginGuard(route, routerState(target))
        );
        const outcome = guard.then(
            value => {
                settled = true;
                return value;
            },
            error => {
                settled = true;
                return error;
            }
        );
        core.ready.resolve();
        await tick();
        assert.equal(settled, false);
        const imperative = await utils.getOidc({ assert: "user logged in" });
        assert.match(await imperative.getAccessToken(), /^access-token-/);
        if (shouldFail) {
            const cause = new Error("profile unavailable");
            rejectUser(cause);
            const error = await outcome;
            assert.ok(error instanceof OidcInitializationError);
            assert.equal(causeOf(error), cause);
            await tick();
            assert.equal(oidc.initializationError, error);
            assert.equal(oidc.isOidcReady, false);
            assert.equal(oidc.isUserLoggedIn, undefined);
        } else {
            resolveUser("Alice");
            assert.equal(await outcome, true);
            await tick();
            assert.equal(oidc.user!(), "Alice");
        }
        assert.equal(core.loginParams, undefined);
    });
}

test("a second Angular instance observes the cached user and subsequent updates", async () => {
    const core = resetCore();
    let revision = 0;
    const base = oidcSpa.withUser(() => ({ revision: ++revision }));
    const first = base.withRuntimeConfigs(params).createUtils();
    app([first.provideOidc()]);
    core.ready.resolve();
    const sharedOidc = await first.getOidc({ assert: "user logged in" });
    const cachedUser = await sharedOidc.getUser();

    core.createOidc = async () => sharedOidc;
    const utils = base.withRuntimeConfigs(params).createUtils();
    const { injector, initialization } = app([utils.provideOidc()]);
    await initialization.donePromise;
    await tick();
    const oidc = runInInjectionContext(injector, () => utils.injectOidc({ assert: "user logged in" }));
    assert.equal(oidc.user(), cachedUser);
    assert.equal(oidc.user().revision, 1);
    await sharedOidc.refreshUser();
    assert.equal(oidc.user().revision, 2);
});

for (const event of [
    new NavigationCancel(1, "/protected", "cancelled", NavigationCancellationCode.GuardRejected),
    new NavigationError(1, "/protected", new Error("navigation failed")),
    new NavigationSkipped(1, "/protected", "skipped")
]) {
    test(`navigation ${event.constructor.name} clears the token return URL`, async () => {
        const core = resetCore();
        const utils = oidcSpa
            .withUser(() => "Alice")
            .withRuntimeConfigs(params)
            .createUtils();
        const events = new Subject();
        const { injector, initialization } = app([
            utils.provideOidc(),
            { provide: Router, useValue: { events, currentNavigation: () => ({ id: 1 }) } }
        ]);
        core.ready.resolve();
        await initialization.donePromise;
        await tick();
        await runInInjectionContext(injector, () =>
            utils.enforceLoginGuard(route, routerState("/protected"))
        );
        events.next(event);
        const imperative = await utils.getOidc({ assert: "user logged in" });
        await imperative.getAccessToken({ scopes: ["email"] });
        assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
    });
}

test("only the current navigation handles a persisted pageshow, and only once", async t => {
    const core = resetCore();
    const utils = oidcSpa
        .withUser(() => "Alice")
        .withRuntimeConfigs(params)
        .createUtils();
    const events = new Subject();
    const first = { id: 1, abort: t.mock.fn() };
    const second = { id: 2, abort: t.mock.fn() };
    let navigation = first;
    const { injector } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events, currentNavigation: () => navigation } }
    ]);
    core.ready.resolve();
    const guard = (target: string) =>
        runInInjectionContext(injector, () => utils.enforceLoginGuard(route, routerState(target)));
    const restore = () =>
        window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));

    await guard("/first");
    navigation = second;
    await guard("/second");
    events.next(new NavigationCancel(1, "/first", "superseded"));
    restore();
    restore();
    assert.equal(first.abort.mock.callCount(), 0);
    assert.equal(second.abort.mock.callCount(), 1);
    assert.equal(events.observed, false);

    navigation = { id: 3, abort: t.mock.fn() };
    await guard("/third");
    injector.destroy();
    restore();
    assert.equal(navigation.abort.mock.callCount(), 0);
    assert.equal(events.observed, false);
});

for (const [current, target, sameUrl] of [
    ["/private/?q=two%20words#security", "/private?q=two+words#security", true],
    ["/private?flag", "/private?flag=", true],
    ["/private?q=two%20words", "/private?q=two%2Bwords", false],
    ["/private#profile", "/private#security", false]
] as const) {
    test(`guard compares the browser URL ${current} with ${target}`, async t => {
        const previousHref = location.href;
        location.href = "https://app.test/base" + current;
        t.after(() => {
            location.href = previousHref;
        });
        const core = resetCore();
        core.loggedIn = false;
        const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
        const { injector } = app([
            utils.provideOidc(),
            {
                provide: Router,
                useValue: { events: new Subject(), currentNavigation: () => ({ id: 1 }) }
            }
        ]);
        core.ready.resolve();
        void runInInjectionContext(injector, () => utils.enforceLoginGuard(route, routerState(target)));
        await tick();
        assert.equal(core.loginParams?.doesCurrentHrefEnforceLogin, sameUrl);
        assert.equal(
            core.loginParams?.returnToUrl,
            sameUrl ? undefined : "https://app.test/base" + target
        );
    });
}

for (const urlUpdateStrategy of ["deferred", "eager"] as const) {
    for (const loggedIn of [false, true]) {
        test(
            `Back from ${
                loggedIn ? "step-up" : "login"
            } cancels the pending ${urlUpdateStrategy} navigation`,
            { timeout: 3000 },
            async t => {
                const previousHref = location.href;
                t.after(() => {
                    location.href = previousHref;
                });
                const core = resetCore();
                core.loggedIn = loggedIn;
                const utils = oidcSpa
                    .withUser(() => "Alice")
                    .withRuntimeConfigs(params)
                    .createUtils();
                const { injector } = app([
                    provideLocationMocks(),
                    provideRouter(
                        [
                            { path: "public", children: [] },
                            {
                                path: "private",
                                canActivateChild: [utils.enforceLoginGuard],
                                children: [
                                    {
                                        path: "vault",
                                        canActivate: [
                                            async () => {
                                                const oidc = utils.injectOidc({
                                                    assert: "user logged in"
                                                });
                                                await oidc.getAccessToken({
                                                    scopes: ["resource:vault"]
                                                });
                                                return true;
                                            }
                                        ],
                                        resolve: {
                                            vault: async () => {
                                                const oidc = utils.injectOidc({
                                                    assert: "user logged in"
                                                });
                                                await oidc.getTokens({
                                                    authorizationParams: { audience: "vault" }
                                                });
                                                return oidc.startAuthorization();
                                            }
                                        },
                                        children: []
                                    }
                                ]
                            }
                        ],
                        withRouterConfig({ urlUpdateStrategy })
                    ),
                    provideHttpClient(
                        withInterceptors([
                            utils.createOidcInterceptor({ shouldInjectAccessToken: () => true })
                        ])
                    ),
                    provideHttpClientTesting(),
                    utils.provideOidc()
                ]);
                core.ready.resolve();
                const router = injector.get(Router);
                injector.get(AngularLocation).onUrlChange(url => {
                    location.href = "https://app.test/base" + url;
                });
                await router.navigateByUrl("/public");
                const target = "/private/vault?tab=profile#security";
                const pending = router.navigateByUrl(target);
                await tick();
                const expected =
                    urlUpdateStrategy === "deferred" ? "https://app.test/base" + target : undefined;
                assert.equal(
                    location.href,
                    urlUpdateStrategy === "deferred"
                        ? "https://app.test/base/public"
                        : "https://app.test/base" + target
                );
                if (loggedIn) {
                    assert.ok(core.authorizationParams);
                    assert.equal(core.authorizationParams.returnToUrl, expected);
                    assert.deepEqual(core.tokenRequests, [
                        { scopes: ["resource:vault"], returnToUrl: expected },
                        { authorizationParams: { audience: "vault" }, returnToUrl: expected }
                    ]);
                    const response = firstValueFrom(injector.get(HttpClient).get("/api"));
                    await tick();
                    injector.get(HttpTestingController).expectOne("/api").flush({});
                    await response;
                    assert.deepEqual(core.tokenRequests.slice(-1)[0], { returnToUrl: expected });
                } else {
                    assert.ok(core.loginParams);
                    assert.equal(core.loginParams.returnToUrl, expected);
                    assert.equal(
                        core.loginParams.doesCurrentHrefEnforceLogin,
                        urlUpdateStrategy === "eager"
                    );
                }
                window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
                assert.ok(router.currentNavigation());
                window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
                assert.equal(await pending, false);
                assert.equal(router.currentNavigation(), null);
                assert.equal(router.url, "/public");
                assert.equal(location.href, "https://app.test/base/public");
                if (loggedIn) {
                    const oidc = await utils.getOidc({ assert: "user logged in" });
                    await oidc.getTokens();
                    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
                }
            }
        );
    }
}

test("anonymous guard preserves query and fragment in the requested route", async () => {
    const core = resetCore();
    core.loggedIn = false;
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const { injector } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events: new Subject(), currentNavigation: () => ({ id: 1 }) } }
    ]);
    core.ready.resolve();
    void runInInjectionContext(injector, () =>
        utils.enforceLoginGuard(route, routerState("/protected?tab=2#section"))
    );
    await tick();
    assert.deepEqual(core.loginParams, {
        returnToUrl: "https://app.test/base/protected?tab=2#section",
        doesCurrentHrefEnforceLogin: false
    });
});

for (const loggedIn of [false, true]) {
    test(`assertions and stable imperative object, loggedIn=${loggedIn}`, async () => {
        const core = resetCore();
        core.loggedIn = loggedIn;
        const utils = oidcSpa
            .withUser(() => "Alice")
            .withRuntimeConfigs(params)
            .createUtils();
        const { injector, initialization } = app([utils.provideOidc()]);
        assert.throws(
            () => runInInjectionContext(injector, () => utils.injectOidc({ assert: "user logged in" })),
            /before auth state was established/
        );
        core.ready.resolve();
        await initialization.donePromise;
        await tick();
        const first = await utils.getOidc();
        assert.equal(first, await utils.getOidc());
        const correct = loggedIn ? "user logged in" : "user not logged in";
        const wrong = loggedIn ? "user not logged in" : "user logged in";
        assert.equal(await utils.getOidc({ assert: correct as "user logged in" }), first);
        await assert.rejects(utils.getOidc({ assert: wrong as "user logged in" }), /Called getOidc/);
        assert.throws(
            () =>
                runInInjectionContext(injector, () =>
                    utils.injectOidc({ assert: wrong as "user logged in" })
                ),
            /Called injectOidc/
        );
        assert.throws(() => utils.injectOidc(), /injection context/);
        const oidc = runInInjectionContext(injector, () => utils.injectOidc());
        if (loggedIn) {
            assert.equal(oidc.user!(), "Alice");
            assert.deepEqual(oidc.authorizationResult, {
                authorizationParams: { kc_action: "UPDATE_PASSWORD" },
                response: { kc_action_status: "success" }
            });
            void oidc.startAuthorization!({
                returnToUrl: "/profile",
                authorizationParams: { kc_action: "UPDATE_PASSWORD" }
            });
            await tick();
            assert.deepEqual(core.authorizationParams, {
                returnToUrl: "/profile",
                authorizationParams: { kc_action: "UPDATE_PASSWORD" }
            });
            void oidc.logout!({ returnToUrl: "/" });
            await tick();
            assert.deepEqual(core.logoutParams, { returnToUrl: "/" });
            assert.equal(await oidc.getAccessToken!(), (await oidc.getTokens!()).accessToken);
        } else {
            assert.equal("getAccessToken" in oidc, false);
            assert.equal("getTokens" in oidc, false);
            void oidc.login!({});
            await tick();
            assert.deepEqual(core.loginParams, { doesCurrentHrefEnforceLogin: false });
            void oidc.login!({ returnToUrl: "/protected" });
            await tick();
            assert.deepEqual(core.loginParams, {
                doesCurrentHrefEnforceLogin: false,
                returnToUrl: "/protected"
            });
        }
    });
}

test("getOidc can wait before the provider and acquire tokens inside createUser", async () => {
    const core = resetCore();
    const utils = oidcSpa
        .withUser<string>(async (): Promise<string> => {
            const oidc = await utils.getOidc({ assert: "user logged in" });
            return `User with ${await oidc.getAccessToken()}`;
        })
        .withRuntimeConfigs(params)
        .createUtils();
    const pending = utils.getOidc({ assert: "user logged in" });
    let settled = false;
    void pending.then(() => {
        settled = true;
    });
    await tick();
    assert.equal(settled, false);
    const { injector, initialization } = app([utils.provideOidc()]);
    core.ready.resolve();
    assert.match(await (await pending).getAccessToken(), /^access-token-/);
    await initialization.donePromise;
    await tick();
    assert.match(
        runInInjectionContext(injector, () => utils.injectOidc()).user!(),
        /^User with access-token-/
    );
});

test("tokens remain available while the user is pending; destroying the app detaches subscriptions", async () => {
    const core = resetCore();
    let resolveUser!: (user: string) => void;
    const utils = oidcSpa
        .withUser(
            () =>
                new Promise<string>(resolve => {
                    resolveUser = resolve;
                })
        )
        .withRuntimeConfigs(params)
        .createUtils();
    const { injector } = app([utils.provideOidc()]);
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    core.ready.resolve();
    const imperative = await utils.getOidc({ assert: "user logged in" });
    assert.match(await imperative.getAccessToken(), /^access-token-/);
    assert.equal(oidc.user, undefined);
    assert.equal(oidc.isOidcReady, false);
    assert.equal(oidc.getTokens, undefined);
    assert.equal(oidc.getAccessToken, undefined);
    imperative.subscribeToTokensChange(() => {});
    imperative.subscribeToUserChange(() => {});
    imperative.subscribeToAutoLogoutState(() => {});
    injector.destroy();
    resolveUser("Alice");
    await tick();
    assert.equal(core.userSubscriptions, 0);
    assert.equal(core.tokenListeners.size, 0);
    assert.equal(core.autoLogoutListeners.size, 0);
});

test("user-dependent interceptors report the initialization cycle", async () => {
    const core = resetCore();
    const utils = oidcSpa
        .withUser(() => firstValueFrom(inject(API).getUser()))
        .withRuntimeConfigs(params)
        .createUtils();
    const { injector, initialization } = app([
        utils.provideOidc(),
        provideHttpClient(
            withInterceptors([
                utils.createOidcInterceptor({
                    shouldInjectAccessToken: () => utils.injectOidc().user!().displayName !== ""
                })
            ])
        ),
        provideHttpClientTesting()
    ]);
    core.ready.resolve();
    await initialization.donePromise;
    await tick();
    const error = runInInjectionContext(injector, () => utils.injectOidc()).initializationError;
    assert.ok(error instanceof OidcInitializationError);
    assert.match(String(causeOf(error)), /Requests made by createUser/);
    injector.get(HttpTestingController).expectNone("/api/user");
});

test("one active browser app per utils, with fresh state after destruction", async () => {
    const utils = oidcSpa
        .withUser(({ idTokenClaims }) => idTokenClaims.name)
        .withRuntimeConfigs(() => ({
            mode: "mock",
            idTokenClaims_mock: mockClaims(inject(INJECTED_NAME))
        }))
        .createUtils();
    const first = app([{ provide: INJECTED_NAME, useValue: "first" }, utils.provideOidc()]);
    await first.initialization.donePromise;
    const firstOidc = await utils.getOidc({ assert: "user logged in" });
    assert.equal(await firstOidc.getUser(), "first");
    assert.throws(() => app([utils.provideOidc()]), /one active application injector/);
    first.injector.destroy();
    const pending = utils.getOidc({ assert: "user logged in" });
    const second = app([{ provide: INJECTED_NAME, useValue: "second" }, utils.provideOidc()]);
    await second.initialization.donePromise;
    const secondOidc = await pending;
    assert.notEqual(firstOidc, secondOidc);
    assert.equal(await secondOidc.getUser(), "second");
});

test(`SSR leaves auth pending`, async () => {
    const core = resetCore();
    let userCalls = 0;
    let configCalls = 0;
    const base = oidcSpa.withUser(() => {
        userCalls++;
        return "Alice";
    });
    const utils = base
        .withRuntimeConfigs(() => {
            configCalls++;
            return params;
        })
        .createUtils();
    const { injector, initialization } = app([
        utils.provideOidc(),
        { provide: PLATFORM_ID, useValue: "server" }
    ]);
    await initialization.donePromise;
    await tick();
    const autoLogoutState = runInInjectionContext(injector, () => utils.injectAutoLogout());
    assert.equal(autoLogoutState().shouldDisplayWarning, false);
    const oidc = runInInjectionContext(injector, () => utils.injectOidc());
    assert.equal(
        runInInjectionContext(injector, () => utils.injectOidc()),
        oidc
    );
    assert.equal(oidc.isOidcReady, false);
    assert.equal(configCalls, 0);
    assert.equal(core.calls, 0);
    assert.equal(userCalls, 0);
    assert.equal(oidc.isUserLoggedIn, undefined);
    assert.equal(oidc.user, undefined);
    assert.equal(oidc.isOidcReady, false);
    await assert.rejects(
        runInInjectionContext(injector, () => utils.enforceLoginGuard(route, routerState("/protected"))),
        /enforceLoginGuard.*RenderMode.Client.*app.routes.server.ts/
    );
});

test("the first client render matches SSR even when core is already ready", async () => {
    const core = resetCore();
    core.loggedIn = false;
    const utils = oidcSpa.withUser(anonymousFactory).withRuntimeConfigs(params).createUtils();
    const server = app([utils.provideOidc(), { provide: PLATFORM_ID, useValue: "server" }]);
    const serverOidc = runInInjectionContext(server.injector, () => utils.injectOidc());
    assert.equal(serverOidc.isOidcReady, false);
    assert.equal(core.calls, 0);

    const appId = "oidc-hydration-test";
    const transferScript = {
        tagName: "SCRIPT",
        textContent: server.injector.get(TransferState).toJson()
    };
    const originalDocument = globalThis.document;
    const browserDocument = {
        ...document,
        getElementById: (id: string) => (id === `${appId}-state` ? transferScript : null)
    };
    const browser = (() => {
        globalThis.document = browserDocument as unknown as Document;
        try {
            return app([
                { provide: APP_ID, useValue: appId },
                { provide: DOCUMENT, useValue: browserDocument },
                utils.provideOidc()
            ]);
        } finally {
            globalThis.document = originalDocument;
        }
    })();
    const browserOidc = runInInjectionContext(browser.injector, () => utils.injectOidc());
    const label = computed(() => (browserOidc.isOidcReady ? "ready" : "pending"));
    core.ready.resolve();
    assert.equal((await utils.getOidc()).isUserLoggedIn, false);
    assert.equal(label(), "pending");
    assert.equal(browserOidc.isUserLoggedIn, serverOidc.isUserLoggedIn);
    for (const listener of browser.injector.get(APP_BOOTSTRAP_LISTENER)) {
        listener({} as Parameters<typeof listener>[0]);
    }
    assert.equal(label(), "ready");
});

test("SSR runtimes do not capture or release the active browser app", async () => {
    const utils = oidcSpa
        .withUser(() => "Alice")
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    const browser = app([utils.provideOidc()]);
    const imperative = await utils.getOidc({ assert: "user logged in" });
    const serverApps = [0, 1].map(() =>
        app([utils.provideOidc(), { provide: PLATFORM_ID, useValue: "server" }])
    );
    const serverOidcs = serverApps.map(({ injector }) =>
        runInInjectionContext(injector, () => utils.injectOidc())
    );
    assert.notEqual(serverOidcs[0], serverOidcs[1]);
    assert(serverOidcs.every(oidc => oidc.isOidcReady === false));
    serverApps.forEach(({ injector }) => injector.destroy());
    assert.equal(await utils.getOidc(), imperative);
    await imperative.getUser();
    await tick();
    assert.equal(runInInjectionContext(browser.injector, () => utils.injectOidc()).isOidcReady, true);
    assert.equal(await imperative.getUser(), "Alice");
});

test("imperative access rejects outside the browser", async () => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { ssr: true } });
    const [exitCode] = await once(worker, "exit");
    assert.equal(exitCode, 0);
});

test("deeply equal users preserve the signal value without recomputing consumers", async () => {
    const core = resetCore();
    let name = "Alice";
    const utils = oidcSpa
        .withUser(() => ({ name, roles: ["member"] }))
        .withRuntimeConfigs(params)
        .createUtils();
    const { injector, initialization } = app([utils.provideOidc()]);
    core.ready.resolve();
    await initialization.donePromise;
    await tick();
    const oidc = runInInjectionContext(injector, () => utils.injectOidc({ assert: "user logged in" }));
    let computations = 0;
    const label = computed(() => {
        computations++;
        return oidc.user().name;
    });
    const initial = oidc.user();
    assert.equal(label(), "Alice");
    await oidc.refreshUser();
    assert.equal(oidc.user(), initial);
    assert.equal(label(), "Alice");
    assert.equal(computations, 1);
    name = "Bob";
    await oidc.refreshUser();
    assert.equal(label(), "Bob");
    assert.equal(computations, 2);
});

test("undefined is a valid application user", async () => {
    const utils = oidcSpa
        .withUser(() => undefined)
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    const { injector, initialization } = app([utils.provideOidc()]);
    await initialization.donePromise;
    await tick();
    assert.equal(
        runInInjectionContext(injector, () => utils.injectOidc({ assert: "user logged in" })).user(),
        undefined
    );
});

for (const failure of ["configs", "user"] as const) {
    test(`the pending state exposes ${failure} errors`, async () => {
        const core = resetCore();
        const cause = new Error("initialization failed");
        const utils = oidcSpa
            .withUser(() => {
                throw cause;
            })
            .withRuntimeConfigs(
                failure === "configs"
                    ? async () => {
                          throw cause;
                      }
                    : params
            )
            .createUtils();
        const { injector, initialization } = app([utils.provideOidc()]);
        const oidc = runInInjectionContext(injector, () => utils.injectOidc());
        const getInitializationError = () => oidc.initializationError;
        assert.equal(getInitializationError(), undefined);
        await initialization.donePromise;
        await tick();
        core.ready.resolve();
        await tick();
        assert.ok(getInitializationError() instanceof OidcInitializationError);
    });
}

test("a navigation cancelled before core is ready cannot redirect or install a return URL", async () => {
    const core = resetCore();
    const utils = oidcSpa
        .withUser(() => "Alice")
        .withRuntimeConfigs(params)
        .createUtils();
    let navigation: { id: number } | null = { id: 1 };
    const events = new Subject();
    const { injector } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events, currentNavigation: () => navigation } }
    ]);
    const guard = runInInjectionContext(injector, () =>
        utils.enforceLoginGuard(route, routerState("/cancelled"))
    );
    navigation = null;
    core.ready.resolve();
    assert.equal(await guard, true);
    const oidc = await utils.getOidc({ assert: "user logged in" });
    await oidc.getTokens({ scopes: ["email"] });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
    assert.equal(core.loginParams, undefined);
});

for (const failure of ["configs", "core", "user"] as const) {
    test(`router alerts and redirects home after ${failure} initialization errors`, async t => {
        const core = resetCore();
        const cause = new Error("initialization failed");
        if (failure === "core") {
            core.error = new OidcInitializationError({
                authResponse: { error: "access_denied", error_description: "Authorization refused" }
            });
        }
        const utils = oidcSpa
            .withUser(() => {
                if (failure === "user") throw cause;
                return "Alice";
            })
            .withRuntimeConfigs(
                failure === "configs"
                    ? async () => {
                          throw cause;
                      }
                    : params
            )
            .createUtils();
        const errors: NavigationError[] = [];
        const alert = t.mock.fn();
        const { injector, initialization } = app([
            provideLocationMocks(),
            provideRouter(
                [
                    { path: "protected", canActivate: [utils.enforceLoginGuard], children: [] },
                    { path: "", pathMatch: "full", children: [] }
                ],
                withNavigationErrorHandler(event => {
                    errors.push(event);
                    if (event.error instanceof OidcInitializationError) {
                        alert(event.error.message);
                        return new RedirectCommand(inject(Router).parseUrl("/"));
                    }
                    return undefined;
                })
            ),
            utils.provideOidc()
        ]);
        core.ready.resolve();
        await initialization.donePromise;
        await tick();
        const oidc = runInInjectionContext(injector, () => utils.injectOidc());
        assert.ok(oidc.initializationError instanceof OidcInitializationError);
        const router = injector.get(Router);
        assert.equal(await router.navigateByUrl("/protected?tab=profile#details"), true);
        assert.equal(router.url, "/");
        assert.equal(errors.length, 1);
        assert.equal(errors[0].error, oidc.initializationError);
        assert.equal(alert.mock.calls.length, 1);
        assert.equal(alert.mock.calls[0].arguments[0], oidc.initializationError.message);
        assert.equal(core.loginParams, undefined);
    });
}

test("a navigation cancelled while constructing the user does not surface its error", async () => {
    const core = resetCore();
    let rejectUser!: (error: Error) => void;
    const utils = oidcSpa
        .withUser(
            () =>
                new Promise<string>((_, reject) => {
                    rejectUser = reject;
                })
        )
        .withRuntimeConfigs(params)
        .createUtils();
    let navigation: { id: number } | null = { id: 1 };
    const events = new Subject();
    const { injector } = app([
        utils.provideOidc(),
        { provide: Router, useValue: { events, getCurrentNavigation: () => navigation } }
    ]);
    const guard = runInInjectionContext(injector, () =>
        utils.enforceLoginGuard(route, routerState("/cancelled"))
    );
    core.ready.resolve();
    await tick();
    navigation = null;
    events.next(
        new NavigationCancel(
            1,
            "/cancelled",
            "cancelled",
            NavigationCancellationCode.SupersededByNewNavigation
        )
    );
    rejectUser(new Error("profile unavailable"));
    assert.equal(await guard, true);
    const oidc = await utils.getOidc({ assert: "user logged in" });
    await oidc.getTokens({ scopes: ["email"] });
    assert.equal(core.tokenRequests.slice(-1)[0]?.returnToUrl, undefined);
});
