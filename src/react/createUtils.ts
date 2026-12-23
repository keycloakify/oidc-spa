import {
    useState,
    useEffect,
    useLayoutEffect,
    useReducer,
    createElement,
    type ReactNode,
    type ComponentType
} from "react";
import type {
    OidcSpaUtils,
    RuntimeConfigs,
    CreateClientUser,
    Oidc_react,
    Oidc,
    TanStackRouterBeforeLoadContextOptionsLike,
    ReactRouterClientDataFunctionArgsLike
} from "./types";
import { OidcInitializationError } from "../core/OidcInitializationError";
import { Deferred } from "../tools/Deferred";
import { isBrowser } from "../tools/isBrowser";
import { assert, type Equals } from "../tools/tsafe/assert";
import { createStatefulEvt, type StatefulReadonlyEvt, type StatefulEvt } from "../tools/StatefulEvt";
import { id } from "../tools/tsafe/id";
import type { OptionallyAsyncGetterOrDirectValue } from "../tools/GetterOrDirectValue";
import { toFullyQualifiedUrl } from "../tools/toFullyQualifiedUrl";
import { getHomeUrlAndValidRedirectUri } from "../core/earlyInit_homeUrlAndValidRedirectUri";

export function createUtils<User, IsClientOnly extends boolean>(params: {
    createClientUser: CreateClientUser<User>;
    getRuntimeConfigsOrRuntimeConfigs: OptionallyAsyncGetterOrDirectValue<void, RuntimeConfigs>;
    isClientOnly: IsClientOnly;
}): OidcSpaUtils<User, IsClientOnly> {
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

    const { useOidc, getOidc, enforceLogin, withLoginEnforced } = (() => {
        const { createClientUser, isClientOnly } = params;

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
                  oidc: Oidc.LoggedIn<User>;
                  dUser: Deferred<
                      | {
                            hasCreateUserThrown: true;
                            initializationError: OidcInitializationError;
                        }
                      | {
                            hasCreateUserThrown: false;
                            evtUser: StatefulReadonlyEvt<User>;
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
                    let runtimeConfigs: RuntimeConfigs;

                    try {
                        runtimeConfigs = await getRuntimeConfigs();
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

                            const oidc = await createMockOidc<User>({
                                createUser_mock: params =>
                                    createClientUser({
                                        isMock: true,
                                        ...params
                                    }),
                                isUserInitiallyLoggedIn: runtimeConfigs.isUserInitiallyLoggedIn ?? true,

                                issuerUri_mock: runtimeConfigs.issuerUri_mock,
                                clientId_mock: runtimeConfigs.clientId_mock,
                                idTokenClaims_mock: runtimeConfigs.idTokenClaims_mock,
                                idToken_mock: runtimeConfigs.idToken_mock,
                                accessToken_mock: runtimeConfigs.accessToken_mock,
                                refreshToken_mock: runtimeConfigs.refreshToken_mock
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

                            let oidc: Oidc<User>;

                            try {
                                oidc = await createOidc<User>({
                                    issuerUri: runtimeConfigs.issuerUri,
                                    clientId: runtimeConfigs.clientId,
                                    idleSessionLifetimeInSeconds:
                                        runtimeConfigs.idleSessionLifetimeInSeconds,
                                    scopes: runtimeConfigs.scopes,
                                    transformAuthorizationUrl: runtimeConfigs.transformAuthorizationUrl,
                                    authorizationParams: runtimeConfigs.authorizationParams,
                                    tokenParams: runtimeConfigs.tokenParams,
                                    sessionRestorationMethod: runtimeConfigs.sessionRestorationMethod,
                                    debugLogs: runtimeConfigs.debugLogs,
                                    __oidcProviderMetadata: runtimeConfigs.__oidcProviderMetadata,
                                    autoLogout_returnToUrl: runtimeConfigs.autoLogout_returnToUrl,
                                    disableDPoP: runtimeConfigs.disableDPoP,
                                    warnUserSecondsBeforeAutoLogout:
                                        runtimeConfigs.warnUserSecondsBeforeAutoLogout,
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
                                        clientId: runtimeConfigs.clientId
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

                    assert(hasResolved, "49332832");

                    if (!ctx.doWeHaveOidcInstance) {
                        break resolve_dUser;
                    }

                    if (!ctx.isUserLoggedIn) {
                        break resolve_dUser;
                    }

                    const { oidc, dUser } = ctx;

                    let evtUser: StatefulEvt<User> | undefined = undefined;

                    const { unsubscribeFromUserChange } = oidc.subscribeToUserChange(({ user }) => {
                        if (evtUser === undefined) {
                            evtUser = createStatefulEvt(() => user);
                        } else {
                            evtUser.current = user;
                        }
                    });

                    let user: User;

                    try {
                        // Initialize from the current tokens; refreshUser() explicitly renews them.
                        user = await oidc.getUser();
                    } catch (error) {
                        unsubscribeFromUserChange();
                        assert(error instanceof OidcInitializationError, "3440334");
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

        const { useOidc } = (() => {
            const { evtAutoLogoutState } = (() => {
                const evtAutoLogoutState = createStatefulEvt<
                    Oidc_react.LoggedIn<unknown>["autoLogoutState"]
                >(() => ({
                    shouldDisplayWarning: false
                }));

                dClientCtx.pr.then(ctx => {
                    if (!ctx.doWeHaveOidcInstance) {
                        return;
                    }

                    if (!ctx.isUserLoggedIn) {
                        return;
                    }

                    ctx.oidc.subscribeToAutoLogoutState(autoLogoutState => {
                        evtAutoLogoutState.current = autoLogoutState;
                    });
                });

                return { evtAutoLogoutState };
            })();

            const useIsomorphicLayoutEffect = isBrowser ? useLayoutEffect : () => {};

            const prNoLongerPending = (async () => {
                if (!isBrowser) {
                    return;
                }

                const ctx = await dClientCtx.pr;

                if (ctx.doWeHaveOidcInstance && ctx.isUserLoggedIn) {
                    await ctx.dUser.pr;
                }
            })();

            const prNever = new Promise<never>(() => {});

            function useOidc(params?: {
                assert?: "user logged in" | "user not logged in";
            }): Oidc_react<User, IsClientOnly> {
                useIsomorphicLayoutEffect(() => {
                    triggerClientInitializationIfNotAlreadyDone();
                }, []);

                const { assert: assert_params } = params ?? {};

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
                          oidc: Oidc.LoggedIn<User>;
                          evtUser: StatefulReadonlyEvt<User>;
                      };

                const state = ((): State => {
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
                })();

                check_assertion: {
                    if (assert_params === undefined) {
                        break check_assertion;
                    }

                    if (!state.isReady) {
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
                            if (!state.isUserLoggedIn) {
                                throw new Error(getMessage("to be logged in but currently they arn't"));
                            }
                            break;
                        case "user not logged in":
                            if (state.isUserLoggedIn) {
                                throw new Error(
                                    getMessage("not to be logged in but currently they are")
                                );
                            }
                            break;
                        default:
                            assert<Equals<typeof assert_params, never>>(false);
                    }
                }

                {
                    const [, reRender] = useReducer(n => n + 1, 0);

                    useEffect(() => {
                        if (state.isReady) {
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

                            reRender();
                        })();

                        return () => {
                            isActive = false;
                        };
                    }, []);
                }

                const [evtIsUserUsed] = useState(() => createStatefulEvt<boolean>(() => false));
                {
                    const evtUser = (() => {
                        if (!state.isReady) {
                            return undefined;
                        }

                        if (!state.isUserLoggedIn) {
                            return undefined;
                        }

                        return state.evtUser;
                    })();

                    const [, reRender] = useReducer(n => n + 1, 0);

                    const user_asReturned = evtUser?.current;

                    useEffect(() => {
                        if (evtUser === undefined) {
                            return;
                        }

                        let isActive = true;
                        let unsubscribe: (() => void) | undefined = undefined;

                        (async () => {
                            if (!evtIsUserUsed.current) {
                                const dUserUsed = new Deferred<void>();

                                const { unsubscribe: unsubscribe_scope } = evtIsUserUsed.subscribe(
                                    () => {
                                        unsubscribe_scope();
                                        dUserUsed.resolve();
                                    }
                                );
                                unsubscribe = unsubscribe_scope;

                                await dUserUsed.pr;

                                if (!isActive) {
                                    return;
                                }
                            }

                            unsubscribe = evtUser.subscribe(() => {
                                reRender();
                            }).unsubscribe;

                            if (evtUser.current !== user_asReturned) {
                                reRender();
                            }
                        })();

                        return () => {
                            isActive = false;
                            unsubscribe?.();
                        };
                    }, [state.isReady]);
                }

                const [evtIsAutoLogoutStateUsed] = useState(() =>
                    createStatefulEvt<boolean>(() => false)
                );
                {
                    const [, reRender] = useReducer(n => n + 1, 0);

                    const autoLogoutState_asReturned = evtAutoLogoutState.current;

                    useEffect(() => {
                        let isActive = true;
                        let unsubscribe: (() => void) | undefined = undefined;

                        (async () => {
                            if (!evtIsAutoLogoutStateUsed.current) {
                                const dAutoLogoutStateUsed = new Deferred<void>();

                                const { unsubscribe: unsubscribe_scope } =
                                    evtIsAutoLogoutStateUsed.subscribe(() => {
                                        unsubscribe_scope();
                                        dAutoLogoutStateUsed.resolve();
                                    });
                                unsubscribe = unsubscribe_scope;

                                await dAutoLogoutStateUsed.pr;

                                if (!isActive) {
                                    return;
                                }
                            }

                            unsubscribe = evtAutoLogoutState.subscribe(() => {
                                reRender();
                            }).unsubscribe;

                            if (evtAutoLogoutState.current !== autoLogoutState_asReturned) {
                                reRender();
                            }
                        })();

                        return () => {
                            isActive = false;
                            unsubscribe?.();
                        };
                    }, []);
                }

                const [hasHydrated, setHasHydratedToTrue] = useReducer(
                    () => true,
                    assert_params !== undefined || isClientOnly ? undefined : false
                );

                useEffect(() => {
                    if (hasHydrated === undefined) {
                        return;
                    }
                    setHasHydratedToTrue();
                }, []);

                // Cache login once authentication is ready; initial renders can be pending.
                const [getLogin] = useState(() => {
                    let login: Oidc_react.NotLoggedIn["login"] | undefined;

                    return (oidc: Oidc.NotLoggedIn) =>
                        (login ??= params =>
                            oidc.login({ doesCurrentHrefEnforceLogin: false, ...params }));
                });

                if (!state.isReady || hasHydrated === false) {
                    // Keep the runtime guard for JavaScript callers while exposing
                    // suspensePromise in TypeScript only in client-only mode.
                    const oidc_react = {
                        isOidcReady: false,
                        autoLogoutState: {
                            shouldDisplayWarning: false
                        },
                        initializationError:
                            !state.isReady && hasHydrated !== false
                                ? state.oidcInitializationError
                                : undefined,
                        get suspensePromise() {
                            if (!isClientOnly || !isBrowser) {
                                throw new Error(
                                    [
                                        "oidc-spa: oidc.suspensePromise requires .withClientOnly()",
                                        "and can only be used in the browser. Components using these",
                                        "utilities must never render on the server, including during",
                                        "build-time prerendering."
                                    ].join(" ")
                                );
                            }

                            if (!state.isReady && state.oidcInitializationError !== undefined) {
                                return prNever;
                            }

                            if (!hasHydrated) {
                                Promise.resolve().then(() => {
                                    triggerClientInitializationIfNotAlreadyDone();
                                });
                            }

                            return prNoLongerPending;
                        }
                    } satisfies Oidc_react.NotReady<true> as Extract<
                        Oidc_react<User, IsClientOnly>,
                        { isOidcReady: false }
                    >;

                    {
                        const pd = Object.getOwnPropertyDescriptor(oidc_react, "suspensePromise");
                        assert(pd !== undefined, "393382");
                        Object.defineProperty(oidc_react, "suspensePromise", {
                            ...pd,
                            enumerable: false
                        });
                    }

                    return oidc_react;
                }

                if (!state.isUserLoggedIn) {
                    return id<Oidc_react.NotLoggedIn>({
                        isOidcReady: true,
                        isUserLoggedIn: false,
                        initializationError: state.oidc.initializationError,
                        issuerUri: state.oidc.issuerUri,
                        clientId: state.oidc.clientId,
                        validRedirectUri: state.oidc.validRedirectUri,
                        autoLogoutState: { shouldDisplayWarning: false },
                        login: getLogin(state.oidc)
                    });
                }

                return id<Oidc_react.LoggedIn<User>>({
                    isOidcReady: true,
                    isUserLoggedIn: true,
                    issuerUri: state.oidc.issuerUri,
                    clientId: state.oidc.clientId,
                    validRedirectUri: state.oidc.validRedirectUri,
                    logout: state.oidc.logout,
                    renewTokens: state.oidc.renewTokens,
                    startAuthorization: state.oidc.startAuthorization,
                    authorizationResult: state.oidc.authorizationResult,
                    isNewBrowserSession: state.oidc.isNewBrowserSession,
                    get autoLogoutState() {
                        evtIsAutoLogoutStateUsed.current = true;
                        return evtAutoLogoutState.current;
                    },
                    get user() {
                        evtIsUserUsed.current = true;
                        return state.evtUser.current;
                    },
                    refreshUser: state.oidc.refreshUser
                });
            }

            return { useOidc };
        })();

        let pendingNavigation: { returnToUrl: string; cleanup: () => void } | undefined;

        const { getOidc } = (() => {
            let oidc_cached: Oidc<User> | undefined = undefined;

            async function getOidc(params?: {
                assert?: "user logged in" | "user not logged in";
            }): Promise<Oidc<User>> {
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

                    if (!ctx.isUserLoggedIn) {
                        return ctx.oidc;
                    }

                    const { oidc } = ctx;

                    const oidc_proxy = id<Oidc.LoggedIn<User>>({
                        ...oidc,
                        startAuthorization: params =>
                            oidc.startAuthorization({
                                ...params,
                                returnToUrl: params?.returnToUrl ?? pendingNavigation?.returnToUrl
                            }),
                        getTokens: params =>
                            oidc.getTokens({
                                ...params,
                                returnToUrl: params?.returnToUrl ?? pendingNavigation?.returnToUrl
                            }),
                        getAccessToken: async (params): Promise<string> => {
                            const { accessToken } = await oidc_proxy.getTokens(params);
                            return accessToken;
                        }
                    });

                    return oidc_proxy;
                })();

                return oidc_cached;
            }

            return { getOidc };
        })();

        async function enforceLogin(
            beforeLoadContextOptionsOrClientDataFunctionArgs:
                | TanStackRouterBeforeLoadContextOptionsLike
                | ReactRouterClientDataFunctionArgsLike,
            next?: () => Promise<unknown>
        ): Promise<void | never> {
            if (!isBrowser) {
                throw new Error(
                    [
                        "oidc-spa: enforceLogin cannot be used on the server",
                        "make sure to mark any route that uses it as ssr: false"
                    ].join(" ")
                );
            }

            if (next === undefined) {
                assert(
                    "cause" in beforeLoadContextOptionsOrClientDataFunctionArgs,
                    "oidc-spa: enforceLogin usage error"
                );
                const beforeLoadContextOptions = beforeLoadContextOptionsOrClientDataFunctionArgs;
                return enforceLogin_tanstackRouter(beforeLoadContextOptions);
            } else {
                assert(
                    "request" in beforeLoadContextOptionsOrClientDataFunctionArgs,
                    "oidc-spa: enforceLogin usage error"
                );
                const clientDataFunctionArgs = beforeLoadContextOptionsOrClientDataFunctionArgs;
                return enforceLogin_reactRouter(clientDataFunctionArgs, next);
            }
        }

        async function enforceLogin_tanstackRouter(
            beforeLoadContextOptions: TanStackRouterBeforeLoadContextOptionsLike
        ): Promise<void | never> {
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
                assert(false, "333203");
            }

            const ctx_user = await ctx.dUser.pr;
            abortController.signal.throwIfAborted();

            if (ctx_user.hasCreateUserThrown) {
                throw ctx_user.initializationError;
            }
        }

        async function enforceLogin_reactRouter(
            clientDataFunctionArgs: ReactRouterClientDataFunctionArgsLike,
            next: () => Promise<unknown>
        ): Promise<void | never> {
            const { request } = clientDataFunctionArgs;

            triggerClientInitializationIfNotAlreadyDone();
            const ctx = await dClientCtx.pr;

            request.signal.throwIfAborted();

            if (!ctx.doWeHaveOidcInstance || !ctx.isUserLoggedIn) {
                if (!ctx.doWeHaveOidcInstance) {
                    throw ctx.oidcInitializationError;
                }

                if (ctx.oidc.initializationError !== undefined) {
                    throw ctx.oidc.initializationError;
                }
            }

            const routingCtx:
                | { isFetcherInitiator: true }
                | { isFetcherInitiator: false; returnToUrl: string; isUrlAlreadyReplaced: boolean } =
                (() => {
                    if (
                        (clientDataFunctionArgs.initiator ??
                            clientDataFunctionArgs.unstable_initiator) === "fetcher"
                    ) {
                        return { isFetcherInitiator: true };
                    }

                    const returnToUrl = clientDataFunctionArgs.url.href;

                    const isUrlAlreadyReplaced = (() => {
                        const normalize = (url: string) => {
                            const url_obj = new URL(url);

                            url_obj.pathname = url_obj.pathname.replace(/\/$/, "");
                            // React Router serializes the query with URLSearchParams (e.g. %20 becomes +).
                            url_obj.search = url_obj.searchParams.toString();

                            return url_obj.href;
                        };

                        return normalize(window.location.href) === normalize(returnToUrl);
                    })();

                    return { isFetcherInitiator: false, returnToUrl, isUrlAlreadyReplaced };
                })();

            if (routingCtx.isFetcherInitiator && !ctx.isUserLoggedIn) {
                throw new Error(
                    "oidc-spa: A React Router fetcher cannot initiate login. Check isUserLoggedIn before fetching a protected route."
                );
            }

            let pendingNavigation_cleanup: (() => void) | undefined = undefined;

            track_pending_navigation: {
                if (routingCtx.isFetcherInitiator) {
                    break track_pending_navigation;
                }

                if (routingCtx.isUrlAlreadyReplaced) {
                    break track_pending_navigation;
                }

                pendingNavigation?.cleanup();

                const cleanup = () => {
                    // A superseded middleware can finish after the next navigation has started.
                    if (pendingNavigation?.cleanup !== cleanup) {
                        return;
                    }
                    pendingNavigation = undefined;
                    window.removeEventListener("pageshow", onPageShow);
                    request.signal.removeEventListener("abort", cleanup);
                };

                pendingNavigation = { returnToUrl: routingCtx.returnToUrl, cleanup };

                const onPageShow = (event: PageTransitionEvent) => {
                    if (!event.persisted) {
                        return;
                    }
                    // Back from the identity provider can restore React Router still awaiting
                    // login or a loader's authorization redirect. Replay the current history
                    // entry to cancel that navigation without reloading the restored page.
                    cleanup();
                    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
                };

                window.addEventListener("pageshow", onPageShow);
                request.signal.addEventListener("abort", cleanup);

                pendingNavigation_cleanup = cleanup;
            }

            try {
                if (!ctx.isUserLoggedIn) {
                    assert(!routingCtx.isFetcherInitiator, "302032");

                    await ctx.oidc.login(
                        routingCtx.isUrlAlreadyReplaced
                            ? {
                                  doesCurrentHrefEnforceLogin: true
                              }
                            : {
                                  doesCurrentHrefEnforceLogin: false,
                                  returnToUrl: routingCtx.returnToUrl
                              }
                    );
                    assert(false, "48144854");
                }

                const ctx_user = await ctx.dUser.pr;
                request.signal.throwIfAborted();

                if (ctx_user.hasCreateUserThrown) {
                    throw ctx_user.initializationError;
                }

                await next();
            } finally {
                pendingNavigation_cleanup?.();
            }
        }

        function withLoginEnforced<Props extends Record<string, unknown>>(params: {
            component: ComponentType<Props>;
            errorComponent?: ComponentType<{ oidcInitializationError: OidcInitializationError }>;
            pendingComponent?: ComponentType;
        }): (props: Props) => ReactNode {
            const {
                component: Component,
                errorComponent: ErrorComponent,
                pendingComponent: PendingComponent
            } = params;

            const useIsomorphicLayoutEffect = isBrowser ? useLayoutEffect : () => {};

            function ComponentWithLoginEnforced(props: Props) {
                const [initializationError_login, setInitializationError_login] = useReducer<
                    OidcInitializationError | undefined,
                    [OidcInitializationError]
                >((...[, error]) => error, undefined);

                useIsomorphicLayoutEffect(() => {
                    let isActive = true;

                    const returnToUrl = location.href;

                    (async () => {
                        const ctx = await dClientCtx.pr;

                        if (!isActive) {
                            return;
                        }

                        if (!ctx.doWeHaveOidcInstance) {
                            return;
                        }

                        if (ctx.isUserLoggedIn) {
                            return;
                        }

                        if (ctx.oidc.initializationError) {
                            return;
                        }

                        try {
                            await ctx.oidc.login({
                                doesCurrentHrefEnforceLogin: true,
                                returnToUrl
                            });
                        } catch (error) {
                            if (!isActive) {
                                return;
                            }

                            if (!(error instanceof OidcInitializationError)) {
                                throw error;
                            }

                            setInitializationError_login(error);
                        }
                    })();

                    return () => {
                        isActive = false;
                    };
                }, []);

                const {
                    isOidcReady,
                    isUserLoggedIn,
                    initializationError = initializationError_login
                } = useOidc();

                if (initializationError !== undefined) {
                    if (ErrorComponent === undefined) {
                        return createElement(
                            "div",
                            { role: "alert" },
                            createElement("p", null, "Authentication initialization failed."),
                            createElement(
                                "pre",
                                { style: { whiteSpace: "pre-wrap" } },
                                initializationError.message
                            ),
                            createElement(
                                "button",
                                { type: "button", onClick: () => window.location.reload() },
                                "Reload page"
                            )
                        );
                    }

                    return createElement(ErrorComponent, {
                        oidcInitializationError: initializationError
                    });
                }

                if (!isOidcReady || !isUserLoggedIn) {
                    return PendingComponent === undefined ? null : createElement(PendingComponent, {});
                }

                return createElement(Component, props);
            }

            ComponentWithLoginEnforced.displayName = `${
                Component.displayName ?? Component.name ?? "Component"
            }WithLoginEnforced`;

            return ComponentWithLoginEnforced;
        }

        return { useOidc, getOidc, enforceLogin, withLoginEnforced };
    })();

    return {
        // @ts-expect-error: We know what we are doing
        useOidc,
        // @ts-expect-error: We know what we are doing
        getOidc,
        enforceLogin,
        withLoginEnforced
    };
}
