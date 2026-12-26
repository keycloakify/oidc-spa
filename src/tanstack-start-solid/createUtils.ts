import { createSignal, createMemo, onSettled, untrack } from "solid-js";
import type {
    OidcSpaUtils,
    RuntimeConfigs,
    Oidc_server,
    CreateClientUser,
    CreateServerUser,
    AccessTokenClaims,
    AutoLogoutState,
    OidcState_solid,
    Oidc_solid,
    AutoLogout_solid,
    Oidc,
    TanStackRouterBeforeLoadContextOptionsLike
} from "./types";
import { OidcInitializationError } from "../core/OidcInitializationError";
import { Deferred } from "../tools/Deferred";
import { isBrowser } from "../tools/isBrowser";
import { assert, type Equals, is } from "../tools/tsafe/assert";
import { createStatefulEvt, type StatefulReadonlyEvt, type StatefulEvt } from "../tools/StatefulEvt";
import { id } from "../tools/tsafe/id";
import type { OptionallyAsyncGetterOrDirectValue } from "../tools/GetterOrDirectValue";
import { createServerFn, createMiddleware } from "@tanstack/solid-start";
// @ts-expect-error: Since our module is not labeled as ESM we don't have the types here.
import { getRequest, setResponseHeader, setResponseStatus } from "@tanstack/solid-start/server";
//import { getRequest, setResponseHeader, setResponseStatus } from "@tanstack/solid-start-server";
import { toFullyQualifiedUrl } from "../tools/toFullyQualifiedUrl";
import { getHomeUrlAndValidRedirectUri } from "../core/earlyInit_homeUrlAndValidRedirectUri";
import type { MaybeAsync } from "../tools/MaybeAsync";
import { createObjectThatThrowsIfAccessed } from "../tools/createObjectThatThrowsIfAccessed";
import { publicEnvNames, toRedactEnvNames } from "virtual:oidc-spa/tanstack-start-public-env";
import type { ValidateAndGetAccessTokenClaims } from "../server";
import * as runExclusive from "../tools/run-exclusive";

export function createUtils<User_client, User_server>(params: {
    createClientUser: CreateClientUser<User_client>;
    createServerUser: CreateServerUser<User_server> | undefined;
    getRuntimeConfigsOrRuntimeConfigs: OptionallyAsyncGetterOrDirectValue<
        { process: { env: Record<string, string> } },
        RuntimeConfigs<User_server>
    >;
}): OidcSpaUtils<User_client, User_server> {
    const getRuntimeConfigs = (() => {
        const { getRuntimeConfigsOrRuntimeConfigs } = params;

        if (typeof getRuntimeConfigsOrRuntimeConfigs === "function") {
            const getRuntimeConfigs = getRuntimeConfigsOrRuntimeConfigs;

            return getRuntimeConfigs;
        } else {
            const runtimeConfigs = getRuntimeConfigsOrRuntimeConfigs;

            return () => runtimeConfigs;
        }
    })();

    const { useOidcState, useOidc, useAutoLogout, getOidc, enforceLogin } = (() => {
        const { createClientUser } = params;

        const dClientCtx = new Deferred<
            | {
                  doWeHaveOidcInstance: false;
                  runtimeConfigs:
                      | {
                            issuerUri: string;
                            clientId: string;
                        }
                      | undefined;
                  oidcInitializationError: OidcInitializationError;
              }
            | {
                  doWeHaveOidcInstance: true;
                  isUserLoggedIn: false;
                  oidc: Oidc.NotLoggedIn;
              }
            | {
                  doWeHaveOidcInstance: true;
                  isUserLoggedIn: true;
                  oidc: Oidc.LoggedIn<User_client>;
                  dUser: Deferred<
                      | {
                            hasCreateUserThrown: true;
                            initializationError: OidcInitializationError;
                        }
                      | {
                            hasCreateUserThrown: false;
                            evtUser: StatefulReadonlyEvt<User_client>;
                        }
                  >;
              }
        >();

        dClientCtx.pr.then(
            ctx => {
                if (!ctx.doWeHaveOidcInstance) {
                    console.error(
                        `oidc-spa: ${ctx.oidcInitializationError}`,
                        ctx.oidcInitializationError
                    );
                }
            },
            // Unexpected initialization errors are handled by the existing callers.
            () => {}
        );

        const { triggerClientInitializationIfNotAlreadyDone } = (() => {
            const d = new Deferred<void>();

            d.pr.then(async () => {
                const runtimeConfigs = await (async () => {
                    class OidcSpaServerEnvRetrievalError extends Error {
                        constructor(params: { envName: string }) {
                            super(
                                `oidc-spa: Env value ${params.envName} couldn't be pulled from server`
                            );
                            Object.setPrototypeOf(this, new.target.prototype);
                        }
                    }

                    let runtimeConfigs: RuntimeConfigs<User_server>;

                    try {
                        const env_server_proxy = new Proxy(
                            publicEnvNames.size === 0 && toRedactEnvNames.size === 0
                                ? {}
                                : await fetchServerEnvVariableValues(),
                            {
                                get: (target, envName) => {
                                    assert(typeof envName === "string");

                                    if (!(envName in target)) {
                                        throw new OidcSpaServerEnvRetrievalError({ envName });
                                    }

                                    return target[envName] ?? undefined;
                                },
                                has: (target, envName) => {
                                    assert(typeof envName === "string");

                                    if (!(envName in target)) {
                                        throw new OidcSpaServerEnvRetrievalError({ envName });
                                    }

                                    return target[envName] !== null;
                                }
                            }
                        ) as Record<string, string>;

                        runtimeConfigs = await getRuntimeConfigs({ process: { env: env_server_proxy } });
                    } catch (error) {
                        dClientCtx.resolve({
                            doWeHaveOidcInstance: false,
                            runtimeConfigs: undefined,
                            oidcInitializationError: new OidcInitializationError({
                                isAuthServerLikelyDown: false,
                                messageOrCause: new Error(
                                    "Error while loading runtime configs on the client",
                                    // @ts-expect-error
                                    { cause: error }
                                )
                            })
                        });

                        await new Promise<never>(() => {});

                        assert(false);
                    }

                    return runtimeConfigs;
                })();

                switch (runtimeConfigs.mode) {
                    case "mock":
                        {
                            const { createMockOidc } = await import("../core/createMockOidc");

                            const oidc = await createMockOidc<User_client>({
                                createUser_mock: params =>
                                    createClientUser({
                                        isMock: true,
                                        ...params
                                    }),
                                isUserInitiallyLoggedIn:
                                    runtimeConfigs.client?.isUserInitiallyLoggedIn ?? true,

                                issuerUri_mock: runtimeConfigs.issuerUri_mock,
                                clientId_mock: runtimeConfigs.client?.clientId_mock,
                                idTokenClaims_mock: runtimeConfigs.client?.idTokenClaims_mock,
                                idToken_mock: runtimeConfigs.client?.idToken_mock,
                                accessToken_mock: runtimeConfigs.accessToken_mock,
                                refreshToken_mock: runtimeConfigs.client?.refreshToken_mock
                            });

                            if (!oidc.isUserLoggedIn) {
                                dClientCtx.resolve({
                                    doWeHaveOidcInstance: true,
                                    isUserLoggedIn: false,
                                    oidc
                                });
                                break;
                            }

                            dClientCtx.resolve({
                                doWeHaveOidcInstance: true,
                                isUserLoggedIn: true,
                                oidc,
                                dUser: new Deferred()
                            });
                        }
                        break;
                    case "real":
                        {
                            const { createOidc } = await import("../core");

                            let oidc: Oidc<User_client>;

                            try {
                                oidc = await createOidc<User_client>({
                                    issuerUri: runtimeConfigs.issuerUri,
                                    clientId: runtimeConfigs.client.clientId,
                                    idleSessionLifetimeInSeconds:
                                        runtimeConfigs.client.idleSessionLifetimeInSeconds,
                                    scopes: runtimeConfigs.client.scopes,
                                    transformAuthorizationUrl:
                                        runtimeConfigs.client.transformAuthorizationUrl,
                                    authorizationParams: runtimeConfigs.client.authorizationParams,
                                    tokenParams: runtimeConfigs.client.tokenParams,
                                    sessionRestorationMethod:
                                        runtimeConfigs.client.sessionRestorationMethod,
                                    debugLogs: runtimeConfigs.debugLogs,
                                    __oidcProviderMetadata: runtimeConfigs.client.__oidcProviderMetadata,
                                    disableDPoP: runtimeConfigs.client.disableDPoP,
                                    createUser: params =>
                                        createClientUser({
                                            isMock: false,
                                            ...params
                                        })
                                });
                            } catch (error) {
                                if (!(error instanceof OidcInitializationError)) {
                                    throw error;
                                }

                                dClientCtx.resolve({
                                    doWeHaveOidcInstance: false,
                                    runtimeConfigs: {
                                        issuerUri: runtimeConfigs.issuerUri,
                                        clientId: runtimeConfigs.client.clientId
                                    },
                                    oidcInitializationError: error
                                });

                                break;
                            }

                            if (!oidc.isUserLoggedIn) {
                                dClientCtx.resolve({
                                    doWeHaveOidcInstance: true,
                                    isUserLoggedIn: false,
                                    oidc
                                });
                                break;
                            }

                            dClientCtx.resolve({
                                doWeHaveOidcInstance: true,
                                isUserLoggedIn: true,
                                oidc,
                                dUser: new Deferred()
                            });
                        }
                        break;
                }

                resolve_dUser: {
                    const { hasResolved, value: ctx } = dClientCtx.getState();

                    assert(hasResolved, "40190390");

                    if (!ctx.doWeHaveOidcInstance) {
                        break resolve_dUser;
                    }

                    if (!ctx.isUserLoggedIn) {
                        break resolve_dUser;
                    }

                    const { oidc, dUser } = ctx;

                    let evtUser: StatefulEvt<User_client> | undefined = undefined;

                    const { unsubscribeFromUserChange } = oidc.subscribeToUserChange(({ user }) => {
                        if (evtUser === undefined) {
                            evtUser = createStatefulEvt(() => user);
                        } else {
                            evtUser.current = user;
                        }
                    });

                    let user: User_client;

                    try {
                        // Initialize from the current tokens; refreshUser() explicitly renews them.
                        user = await oidc.getUser();
                    } catch (error) {
                        unsubscribeFromUserChange();
                        assert(error instanceof OidcInitializationError, "53969116");
                        dUser.resolve({
                            hasCreateUserThrown: true,
                            initializationError: error
                        });
                        break resolve_dUser;
                    }

                    // getUser() may return an already cached user without triggering
                    // the subscription if another instance initialized the user first.
                    if (evtUser === undefined) {
                        evtUser = createStatefulEvt(() => user);
                    }

                    dUser.resolve({
                        hasCreateUserThrown: false,
                        evtUser
                    });
                }
            });

            function triggerClientInitializationIfNotAlreadyDone(): void {
                d.resolve();
            }

            return { triggerClientInitializationIfNotAlreadyDone };
        })();

        const { useOidcState, useOidc } = (() => {
            type State =
                | {
                      isReady: false;
                      oidcInitializationError: OidcInitializationError | undefined;
                  }
                | {
                      isReady: true;
                      isUserLoggedIn: false;
                      oidc: Oidc.NotLoggedIn;
                  }
                | {
                      isReady: true;
                      isUserLoggedIn: true;
                      oidc: Oidc.LoggedIn<User_client>;
                      evtUser: StatefulReadonlyEvt<User_client>;
                  };

            const getState = (): State => {
                const { hasResolved, value: ctx } = dClientCtx.getState();

                if (!hasResolved) {
                    return {
                        isReady: false,
                        oidcInitializationError: undefined
                    };
                }

                if (!ctx.doWeHaveOidcInstance) {
                    return {
                        isReady: false,
                        oidcInitializationError: ctx.oidcInitializationError
                    };
                }

                if (!ctx.isUserLoggedIn) {
                    return {
                        isReady: true,
                        isUserLoggedIn: false,
                        oidc: ctx.oidc
                    };
                }

                const { hasResolved: hasResolved_user, value: ctx_user } = ctx.dUser.getState();

                if (!hasResolved_user) {
                    return {
                        isReady: false,
                        oidcInitializationError: undefined
                    };
                }

                if (ctx_user.hasCreateUserThrown) {
                    return {
                        isReady: false,
                        oidcInitializationError: ctx_user.initializationError
                    };
                }

                return {
                    isReady: true,
                    isUserLoggedIn: true,
                    oidc: ctx.oidc,
                    evtUser: ctx_user.evtUser
                };
            };

            function useOidcState(): OidcState_solid {
                // NOTE: onSettled only runs in the browser.
                onSettled(() => {
                    triggerClientInitializationIfNotAlreadyDone();
                });

                // NOTE: A component function runs only once in Solid,
                // the state is a signal instead of being recomputed on each render.
                const [state, setState] = createSignal<State>(getState());

                {
                    onSettled(() => {
                        if (untrack(state).isReady) {
                            return;
                        }

                        let isActive = true;

                        (async () => {
                            const ctx = await dClientCtx.pr;

                            if (!isActive) {
                                return;
                            }

                            if (ctx.doWeHaveOidcInstance && ctx.isUserLoggedIn) {
                                await ctx.dUser.pr;
                                if (!isActive) {
                                    return;
                                }
                            }

                            setState(getState());
                        })();

                        return () => {
                            isActive = false;
                        };
                    });
                }

                const [hasHydrated, setHasHydrated] = createSignal(false);

                onSettled(() => {
                    setHasHydrated(true);
                });

                const isOidcReady = createMemo(() => hasHydrated() && state().isReady);

                const isUserLoggedIn = createMemo(() => {
                    const state_current = state();

                    if (!hasHydrated() || !state_current.isReady) {
                        return undefined;
                    }

                    return state_current.isUserLoggedIn;
                });

                const initializationError = createMemo(() => {
                    const state_current = state();

                    if (!hasHydrated()) {
                        return undefined;
                    }

                    if (!state_current.isReady) {
                        return state_current.oidcInitializationError;
                    }

                    if (state_current.isUserLoggedIn) {
                        return undefined;
                    }

                    return state_current.oidc.initializationError;
                });

                return { isOidcReady, isUserLoggedIn, initializationError };
            }

            function useOidc(params: { assert: "user logged in" }): Oidc_solid.LoggedIn<User_client>;
            function useOidc(params: { assert: "user not logged in" }): Oidc_solid.NotLoggedIn;
            function useOidc(params: {
                assert: "user logged in" | "user not logged in";
            }): Oidc_solid.LoggedIn<User_client> | Oidc_solid.NotLoggedIn {
                const { assert: assert_params } = params;

                // NOTE: A component function runs only once in Solid and the assertion
                // is mandatory, the state can't change while the component is mounted.
                const state_current = getState();

                if (!state_current.isReady) {
                    throw new Error(
                        [
                            "oidc-spa: There is a logic error in the application.",
                            `you called useOidc({ assert: "${assert_params}" }) but`,
                            ...(isBrowser
                                ? [
                                      "the component making this call was rendered before",
                                      "the auth state of the user was established."
                                  ]
                                : ["we are on the server, this assertion will always be wrong."]),
                            "\nTo avoid this error make sure to check isOidcReady higher in the tree."
                        ].join(" ")
                    );
                }

                const getMessage = (v: string) =>
                    [
                        "oidc-spa: There is a logic error in the application.",
                        `If this component is mounted the user is supposed ${v}.`,
                        "An explicit assertion was made in this sense."
                    ].join(" ");

                switch (assert_params) {
                    case "user logged in":
                        if (!state_current.isUserLoggedIn) {
                            throw new Error(getMessage("to be logged in but currently they arn't"));
                        }
                        break;
                    case "user not logged in":
                        if (state_current.isUserLoggedIn) {
                            throw new Error(getMessage("not to be logged in but currently they are"));
                        }
                        break;
                    default:
                        assert<Equals<typeof assert_params, never>>(false);
                }

                if (!state_current.isUserLoggedIn) {
                    const { oidc } = state_current;

                    return id<Oidc_solid.NotLoggedIn>({
                        issuerUri: oidc.issuerUri,
                        clientId: oidc.clientId,
                        validRedirectUri: oidc.validRedirectUri,
                        login: params => oidc.login({ doesCurrentHrefEnforceLogin: false, ...params })
                    });
                }

                const { oidc, evtUser } = state_current;

                // NOTE: Reading the user tracks this signal, only the computations
                // that actually use the user are re-executed when it changes.
                const [trackUser, notifyUserChanged] = createSignal<void>(undefined, { equals: false });

                onSettled(() => {
                    const { unsubscribe } = evtUser.subscribe(() => {
                        notifyUserChanged();
                    });

                    // NOTE: The user might have changed between the render and this callback.
                    notifyUserChanged();

                    return () => {
                        unsubscribe();
                    };
                });

                return id<Oidc_solid.LoggedIn<User_client>>({
                    issuerUri: oidc.issuerUri,
                    clientId: oidc.clientId,
                    validRedirectUri: oidc.validRedirectUri,
                    logout: oidc.logout,
                    renewTokens: oidc.renewTokens,
                    startAuthorization: oidc.startAuthorization,
                    authorizationResult: oidc.authorizationResult,
                    isNewBrowserSession: oidc.isNewBrowserSession,
                    user: () => {
                        trackUser();
                        return evtUser.current;
                    },
                    refreshUser: oidc.refreshUser
                });
            }

            return { useOidcState, useOidc };
        })();

        const { getOidc } = (() => {
            let oidc_cached: Oidc<User_client> | undefined = undefined;

            async function getOidc(params?: {
                assert?: "user logged in" | "user not logged in";
            }): Promise<Oidc<User_client>> {
                if (!isBrowser) {
                    throw new Error(
                        [
                            "oidc-spa: getOidc() can't be used on the server",
                            "if you use it in a loader, make sure to mark the route",
                            "as `ssr: false`."
                        ].join(" ")
                    );
                }

                triggerClientInitializationIfNotAlreadyDone();

                const ctx = await dClientCtx.pr;

                if (params?.assert === "user logged in") {
                    if (!ctx.doWeHaveOidcInstance || !ctx.isUserLoggedIn) {
                        throw new Error(
                            [
                                "oidc-spa: Called getOidc({ assert: 'user logged in' })",
                                "but the user is not currently logged in."
                            ].join(" ")
                        );
                    }
                }

                if (params?.assert === "user not logged in") {
                    if (ctx.doWeHaveOidcInstance && ctx.isUserLoggedIn) {
                        throw new Error(
                            [
                                "oidc-spa: Called getOidc({ assert: 'user not logged in' })",
                                "but the user is currently logged in."
                            ].join(" ")
                        );
                    }
                }

                if (oidc_cached !== undefined) {
                    return oidc_cached;
                }

                oidc_cached = await (async () => {
                    if (!ctx.doWeHaveOidcInstance) {
                        return id<Oidc.NotLoggedIn>({
                            isUserLoggedIn: false,
                            issuerUri:
                                ctx.runtimeConfigs === undefined
                                    ? "https://not-resolved-yet"
                                    : toFullyQualifiedUrl({
                                          urlish: ctx.runtimeConfigs.issuerUri,
                                          doAssertNoQueryParams: true,
                                          doOutputWithTrailingSlash: false,
                                          rootUrl_fullyQualified: window.location.origin
                                      }),
                            clientId:
                                ctx.runtimeConfigs === undefined
                                    ? "not-resolved-yet"
                                    : ctx.runtimeConfigs.clientId,
                            get validRedirectUri() {
                                try {
                                    return getHomeUrlAndValidRedirectUri().validRedirectUri;
                                } catch {
                                    return "redirect-uri-is-unknown";
                                }
                            },
                            login: async () => {
                                throw ctx.oidcInitializationError;
                            },
                            initializationError: ctx.oidcInitializationError
                        });
                    }

                    return ctx.oidc;
                })();

                return oidc_cached;
            }

            return { getOidc };
        })();

        function useAutoLogout(
            params: Parameters<Oidc.LoggedIn["setAutoLogoutParams"]>[0] = {}
        ): AutoLogout_solid {
            const [autoLogoutState, setAutoLogoutState] = createSignal<AutoLogoutState>({
                shouldDisplayWarning: false
            });

            // NOTE: A component function runs only once in Solid, the params can't change.
            onSettled(() => {
                let isActive = true;

                getOidc().then(oidc => {
                    if (!isActive || !oidc.isUserLoggedIn) {
                        return;
                    }

                    oidc.setAutoLogoutParams(params);
                });

                return () => {
                    isActive = false;
                };
            });

            onSettled(() => {
                let isActive = true;
                let unsubscribe: (() => void) | undefined = undefined;

                getOidc().then(oidc => {
                    if (!isActive || !oidc.isUserLoggedIn) {
                        return;
                    }

                    const { unsubscribeFromAutoLogoutState } = oidc.subscribeToAutoLogoutState(
                        autoLogoutState => {
                            setAutoLogoutState(autoLogoutState);
                        }
                    );

                    unsubscribe = unsubscribeFromAutoLogoutState;
                });

                return () => {
                    isActive = false;
                    unsubscribe?.();
                };
            });

            const shouldDisplayWarning = () => autoLogoutState().shouldDisplayWarning;

            const secondsLeftBeforeAutoLogout = () => {
                const autoLogoutState_current = autoLogoutState();

                if (!autoLogoutState_current.shouldDisplayWarning) {
                    throw new Error(
                        [
                            "oidc-spa: There is a logic error in the application.",
                            "secondsLeftBeforeAutoLogout() was read while shouldDisplayWarning() is false.",
                            "Read it under <Show when={shouldDisplayWarning()}>."
                        ].join(" ")
                    );
                }

                return autoLogoutState_current.secondsLeftBeforeAutoLogout;
            };

            return { shouldDisplayWarning, secondsLeftBeforeAutoLogout };
        }

        async function enforceLogin(
            beforeLoadContextOptions: TanStackRouterBeforeLoadContextOptionsLike
        ): Promise<void | never> {
            if (!isBrowser) {
                throw new Error(
                    [
                        "oidc-spa: enforceLogin cannot be used on the server",
                        "make sure to mark any route that uses it as ssr: false"
                    ].join(" ")
                );
            }

            // Even when logged in, a loader requesting a token for another API may need to redirect.
            // Throwing in beforeLoad skips the protected subtree until the user actually navigates.
            if (beforeLoadContextOptions.cause === "preload") {
                throw new Error("oidc-spa: Skipping preload of a protected route.");
            }

            const { abortController } = beforeLoadContextOptions;

            triggerClientInitializationIfNotAlreadyDone();
            const ctx = await dClientCtx.pr;

            abortController.signal.throwIfAborted();

            if (!ctx.doWeHaveOidcInstance || !ctx.isUserLoggedIn) {
                if (!ctx.doWeHaveOidcInstance) {
                    throw ctx.oidcInitializationError;
                }

                if (ctx.oidc.initializationError !== undefined) {
                    throw ctx.oidc.initializationError;
                }
            }

            if (!ctx.isUserLoggedIn) {
                await ctx.oidc.login({
                    doesCurrentHrefEnforceLogin: true
                });
                assert(false, "20041425");
            }

            const ctx_user = await ctx.dUser.pr;
            abortController.signal.throwIfAborted();

            if (ctx_user.hasCreateUserThrown) {
                throw ctx_user.initializationError;
            }
        }

        return { useOidcState, useOidc, useAutoLogout, getOidc, enforceLogin };
    })();

    const { oidcFnMiddleware, oidcRequestMiddleware } = (() => {
        if (params.createServerUser === undefined) {
            return {
                oidcFnMiddleware: undefined,
                oidcRequestMiddleware: undefined
            };
        }

        const { createServerUser } = params;

        const { getLazyServerMaterial } = (() => {
            type R = R_Success | R_Error;

            type R_Success = { isSuccess: true } & (
                | {
                      isMock: true;
                      runtimeConfigs_mock: RuntimeConfigs.Mock<true>;
                  }
                | {
                      isMock: false;
                      enableDebugLogs: boolean;
                      validateAndGetAccessTokenClaims: ValidateAndGetAccessTokenClaims<AccessTokenClaims>;
                  }
            );

            type R_Error = {
                isSuccess: false;
            };

            let cachedReturn: R_Success | undefined = undefined;

            const getLazyServerMaterial = runExclusive.build(async (): Promise<R> => {
                if (cachedReturn !== undefined) {
                    return cachedReturn;
                }

                const missingEnvNames = new Set<string>();

                const env_proxy = new Proxy<Record<string, string>>(
                    {},
                    {
                        get: (...[, envName]) => {
                            assert(typeof envName === "string");

                            const value = process.env[envName];

                            if (!value) {
                                missingEnvNames.add(envName);
                            }

                            return value;
                        },
                        has: (...[, envName]) => {
                            assert(typeof envName === "string");
                            return envName in process.env;
                        }
                    }
                );

                let runtimeConfigs: RuntimeConfigs<User_server>;

                try {
                    runtimeConfigs = await getRuntimeConfigs({ process: { env: env_proxy } });
                } catch (error) {
                    console.error(`oidc-spa: Error thrown by the getter of runtime configs`, error);
                    return { isSuccess: false };
                }

                if (runtimeConfigs.mode === "real") {
                    assert("server" in runtimeConfigs);
                    if (
                        !runtimeConfigs.issuerUri ||
                        (() => {
                            switch (runtimeConfigs.server.accessTokenValidationMethod) {
                                case "introspection endpoint":
                                    return (
                                        !runtimeConfigs.server.clientId ||
                                        !runtimeConfigs.server.clientSecret
                                    );
                                case "offline JWT validation":
                                    return !runtimeConfigs.server.expectedAccessTokenAudience;
                                default:
                                    assert<Equals<typeof runtimeConfigs.server, never>>;
                            }
                        })()
                    ) {
                        throw new Error(
                            [
                                "oidc-spa: Incorrect configuration provided:\n",
                                JSON.stringify(runtimeConfigs, null, 2),
                                ...(missingEnvNames.size === 0
                                    ? []
                                    : [
                                          "\nYou probably forgot to define the environnement variables:",
                                          Array.from(missingEnvNames).join(", ")
                                      ])
                            ].join(" ")
                        );
                    }
                }

                switch (runtimeConfigs.mode) {
                    case "mock": {
                        assert(is<RuntimeConfigs.Mock<true>>(runtimeConfigs));
                        return (cachedReturn = {
                            isSuccess: true,
                            isMock: true as const,
                            runtimeConfigs_mock: runtimeConfigs
                        });
                    }
                    case "real": {
                        assert("server" in runtimeConfigs);

                        const { oidcSpa: oidcSpa_server } = await import("../server");

                        const { validateAndGetAccessTokenClaims } = oidcSpa_server
                            .withRuntimeConfigs({
                                mode: "real",
                                issuerUri: runtimeConfigs.issuerUri,
                                accessTokenValidation: (() => {
                                    switch (runtimeConfigs.server.accessTokenValidationMethod) {
                                        case "introspection endpoint":
                                            return {
                                                method: "introspection endpoint",
                                                clientId: runtimeConfigs.server.clientId,
                                                clientSecret: runtimeConfigs.server.clientSecret
                                            };
                                        case "offline JWT validation":
                                            return {
                                                method: "offline JWT validation",
                                                expectedAudience:
                                                    runtimeConfigs.server.expectedAccessTokenAudience
                                            };
                                        default:
                                            assert<Equals<typeof runtimeConfigs.server, never>>(false);
                                    }
                                })()
                            })
                            .createUtils();

                        return (cachedReturn = {
                            isSuccess: true,
                            isMock: false as const,
                            validateAndGetAccessTokenClaims,
                            enableDebugLogs: runtimeConfigs.debugLogs ?? false
                        });
                    }
                    default:
                        assert<Equals<typeof runtimeConfigs, never>>(false);
                }
            });

            return { getLazyServerMaterial };
        })();

        function createFunctionMiddlewareServerFn(params?: {
            require?: "authed request";
            hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
        }) {
            return async (options: {
                next: (options: { context: { oidc: Oidc_server<User_server> } }) => any;
            }): Promise<any> => {
                const { next } = options;

                const serverMaterial = await getLazyServerMaterial();

                if (!serverMaterial.isSuccess) {
                    setResponseStatus(500);
                    throw new Error("Internal Server Error");
                }

                if (serverMaterial.isMock) {
                    const { runtimeConfigs_mock } = serverMaterial;

                    const accessToken_mock =
                        runtimeConfigs_mock.accessToken_mock ??
                        id<typeof import("../core/createMockOidc").ACCESS_TOKEN_MOCK_DEFAULT>(
                            "mocked-access-token"
                        );

                    let user_mock: User_server;

                    try {
                        user_mock = await createServerUser({
                            isMock: true,
                            accessToken: accessToken_mock,
                            accessTokenClaims:
                                runtimeConfigs_mock.server?.accessTokenClaims_mock ??
                                createObjectThatThrowsIfAccessed<AccessTokenClaims>({
                                    debugMessage: "No accessTokenClaims_mock provided"
                                })
                        });
                    } catch (error) {
                        console.error(
                            `oidc-spa: Error thrown while calling createServerUser with mock identity`,
                            error
                        );
                        setResponseStatus(500);
                        throw new Error("Internal Server Error");
                    }

                    return next({
                        context: {
                            oidc: id<Oidc_server<User_server>>(
                                id<Oidc_server.LoggedIn<User_server>>({
                                    isAuthedRequest: true,
                                    accessToken: accessToken_mock,
                                    user: user_mock
                                })
                            )
                        }
                    });
                }

                const { validateAndGetAccessTokenClaims, enableDebugLogs } = serverMaterial;

                const log = (() => {
                    if (!enableDebugLogs) {
                        return undefined;
                    }

                    return id<typeof console.log>((...[first, ...rest]) => {
                        const label = "oidc-spa";

                        if (typeof first === "string") {
                            console.log(...[`${label}: ${first}`, ...rest]);
                        } else {
                            console.log(...[`${label}:`, first, ...rest]);
                        }
                    });
                })();

                const { extractRequestAuthContext } = await import(
                    "../server/extractRequestAuthContext"
                );

                const requestAuthContext = extractRequestAuthContext({
                    request: getRequest() as Request,
                    trustProxy: true
                });

                if (requestAuthContext === undefined) {
                    if (params?.require === "authed request") {
                        const wwwAuthenticateResponseHeaderValue =
                            'Bearer error="invalid_request", error_description="Missing access token"';
                        setResponseHeader("WWW-Authenticate", wwwAuthenticateResponseHeaderValue);
                        setResponseStatus(401, "Unauthorized");
                        throw new Error(wwwAuthenticateResponseHeaderValue);
                    }
                    return next({
                        context: {
                            oidc: id<Oidc_server<User_server>>(
                                id<Oidc_server.NotLoggedIn>({
                                    isAuthedRequest: false
                                })
                            )
                        }
                    });
                }

                if (!requestAuthContext.isWellFormed) {
                    const wwwAuthenticateResponseHeaderValue =
                        'Bearer error="invalid_request", error_description="Malformed or unsupported request"';
                    setResponseHeader("WWW-Authenticate", wwwAuthenticateResponseHeaderValue);
                    setResponseStatus(400, "Bad Request");
                    throw new Error(wwwAuthenticateResponseHeaderValue);
                }

                const {
                    isSuccess,
                    debugErrorMessage,
                    accessToken,
                    accessTokenClaims,
                    recommendedHttpErrorStatusCode
                } = await validateAndGetAccessTokenClaims(requestAuthContext.accessTokenAndMetadata);

                if (!isSuccess) {
                    log?.(debugErrorMessage);
                    setResponseStatus(recommendedHttpErrorStatusCode);
                    const wwwAuthenticateResponseHeaderValue = `Bearer error="invalid_request", error_description="${(() => {
                        switch (recommendedHttpErrorStatusCode) {
                            case 401:
                                return "Invalid token";
                            case 500:
                                return "Internal server error";
                            case 503:
                                return "Retry later";
                        }
                    })()}"`;
                    setResponseHeader("WWW-Authenticate", wwwAuthenticateResponseHeaderValue);
                    throw new Error(wwwAuthenticateResponseHeaderValue);
                }

                let user: User_server;

                try {
                    user = await createServerUser({
                        isMock: false,
                        accessToken,
                        accessTokenClaims
                    });
                } catch (error) {
                    log?.(`oidc-spa: Error thrown while calling createServerUser`, error);
                    setResponseStatus(500);
                    throw new Error("Internal Server Error");
                }

                check_authorization: {
                    const getHasAuthorization = params?.hasAuthorization;

                    if (getHasAuthorization === undefined) {
                        break check_authorization;
                    }

                    let hasAuthorization: boolean;

                    try {
                        hasAuthorization = await getHasAuthorization({ user });
                    } catch (error) {
                        log?.(`oidc-spa: Error thrown while calling hasAuthorization`, error);
                        setResponseStatus(500);
                        throw new Error("Internal Server Error");
                    }

                    if (hasAuthorization) {
                        break check_authorization;
                    }

                    log?.("Unauthorized request rejected");

                    setResponseStatus(403);

                    const wwwAuthenticateResponseHeaderValue =
                        'Bearer error="insufficient_scope", error_description="Insufficient privileges"';

                    setResponseHeader("WWW-Authenticate", wwwAuthenticateResponseHeaderValue);

                    throw new Error(wwwAuthenticateResponseHeaderValue);
                }

                return next({
                    context: {
                        oidc: id<Oidc_server<User_server>>(
                            id<Oidc_server.LoggedIn<User_server>>({
                                isAuthedRequest: true,
                                accessToken,
                                user
                            })
                        )
                    }
                });
            };
        }

        function oidcRequestMiddleware(params?: {
            require?: "authed request";
            hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
        }) {
            return createMiddleware({ type: "request" }).server<{
                oidc: Oidc_server<User_server>;
            }>(createFunctionMiddlewareServerFn(params));
        }

        function oidcFnMiddleware(params?: {
            require?: "authed request";
            hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
        }) {
            return createMiddleware({ type: "function" })
                .client(async ({ next }) => {
                    const oidc = await getOidc();

                    if (params?.require === "authed request" && !oidc.isUserLoggedIn) {
                        throw new Error(
                            [
                                "oidc-spa: You used oidcFnMiddleware({ require: 'authed request' })",
                                "but the server function the middleware was attached to was called",
                                "while the user is not logged in."
                            ].join(" ")
                        );
                    }

                    if (!oidc.isUserLoggedIn) {
                        return next();
                    }

                    return next({
                        headers: {
                            Authorization: `Bearer ${await oidc.getAccessToken()}`
                        }
                    });
                })
                .server<{
                    oidc: Oidc_server<AccessTokenClaims>;
                }>(createFunctionMiddlewareServerFn(params));
        }

        return { oidcRequestMiddleware, oidcFnMiddleware };
    })();

    // @ts-expect-error
    return {
        useOidcState,
        useOidc,
        useAutoLogout,
        getOidc,
        enforceLogin,
        oidcFnMiddleware,
        oidcRequestMiddleware
    };
}

const fetchServerEnvVariableValues = createServerFn({ method: "GET" }).handler(async () => ({
    ...Object.fromEntries(
        Array.from(publicEnvNames).map(envVarName => [envVarName, process.env[envVarName] ?? null])
    ),
    ...Object.fromEntries(
        Array.from(toRedactEnvNames).map(envVarName => [envVarName, "redacted on client"])
    )
}));
