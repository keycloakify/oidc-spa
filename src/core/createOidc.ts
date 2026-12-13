import {
    UserManager as OidcClientTsUserManager,
    WebStorageStateStore,
    type User as OidcClientTsUser,
    InMemoryWebStorage
} from "../vendor/frontend/oidc-client-ts";
import type { Oidc, ParamsOfCreateOidc, OidcProviderMetadata, OidcTokens } from "./types";
import { fetchOidcProviderMetadata } from "./fetchOidcProviderMetadata";
import { assert, type Equals } from "../tools/tsafe/assert";
import { id } from "../tools/tsafe/id";
import { Deferred } from "../tools/Deferred";
import { createEvtIsUserActive } from "./evtIsUserActive";
import { createStartCountdown } from "../tools/startCountdown";
import { toHumanReadableDuration } from "../tools/toHumanReadableDuration";
import { toFullyQualifiedUrl } from "../tools/toFullyQualifiedUrl";
import { OidcInitializationError } from "./OidcInitializationError";
import {
    type StateData,
    generateOidcSpaBrandedStateUrlParamValue,
    STATE_STORE_KEY_PREFIX,
    getStateData
} from "./StateData";
import { notifyOtherTabsOfLogout, getPrOtherTabLogout } from "./logoutPropagationToOtherTabs";
import { notifyOtherTabsOfLogin, getPrOtherTabLogin } from "./loginPropagationToOtherTabs";
import { createOidcClientTsUserToTokens } from "./oidcClientTsUserToTokens";
import { createLoginSilent } from "./loginSilent";
import { authResponseToUrl, type AuthResponse } from "./AuthResponse";
import { getPersistedAuthState, persistAuthState } from "./persistedAuthState";
import { createEvt } from "../tools/Evt";
import { getAreSameSite } from "../tools/sameSite";
import {
    createLoginOrStartAuthorization,
    getPrSafelyRestoredFromBfCacheAfterLoginBackNavigationOrInitializationError,
    getAuthorizationAudienceAndResourceParamsValues
} from "./loginOrStartAuthorization";
import { createLazySessionStorage } from "../tools/lazySessionStorage";
import {
    startLoginOrRefreshProcess,
    waitForAllOtherOngoingLoginOrRefreshProcessesToComplete
} from "./ongoingLoginOrRefreshProcesses";
import { createGetIsNewBrowserSession } from "./isNewBrowserSession";
import { getIsOnline } from "../tools/getIsOnline";
import { createGetAppServerDateNow } from "../tools/createGetAppServerDateNow";
import { isNetworkError } from "../tools/isNetworkError";
import { isKeycloak } from "../keycloak-utils/isKeycloak";
import { INFINITY_TIME } from "../tools/INFINITY_TIME";
import { getRootRelativeOriginalLocationHref_earlyInit } from "./earlyInit_rootRelativeOriginalLocationHref";
import { getIsLikelyDevServer } from "../tools/isLikelyDevServer";
import { createObjectThatThrowsIfAccessed } from "../tools/createObjectThatThrowsIfAccessed";
import {
    evtIsThereMoreThanOneInstanceThatCantUseIframes,
    notifyNewInstanceThatCantUseIframes
} from "./instancesThatCantUseIframes";
import { ensureNonBlankPaint } from "../tools/ensureNonBlankPaint";
import { setRoutingCookie, clearRoutingCookie } from "./RoutingCookie";
import { loadWebCryptoFallback, hasLoadedWebCryptoFallback } from "../tools/loadWebCryptoFallback";
import type { Evt } from "../tools/Evt";
import { SESSION_STORAGE_GLOBAL_PREFIX } from "../tools/lazySessionStorage";
import { createGetUser } from "./createGetUser";
import { fnv1aHashToHex } from "../tools/fnv1aHashToHex";
import { noUndefined } from "../tools/tsafe/noUndefined";
import { addOrUpdateSearchParam } from "../tools/urlSearchParams";
import { deepLinkToRootRelativeUrl } from "../tools/deepLinkToRootRelativeUrl";
import { simulateUserInteraction as resetAutoLogoutCountdown } from "../tools/getPrUserInteraction";
import { Mutex } from "../tools/async-mutex";
import { getIsDeepLink } from "../tools/isDeepLink";
import { getHomeUrlAndValidRedirectUri } from "./earlyInit_homeUrlAndValidRedirectUri";

// NOTE: Replaced at build time
const VERSION = "{{OIDC_SPA_VERSION}}";

const globalContext = {
    prOidcByConfigId: new Map<string, Promise<Oidc<any>>>(),
    hasLogoutBeenCalled: id<boolean>(false),
    dExports_earlyInit: new Deferred<Exports_earlyInit>(),
    dExports_tokenSubstitution: new Deferred<Exports_tokenSubstitution>(),
    dExports_DPoP: new Deferred<Exports_DPoP>(),
    mutex: new Mutex(),
    autoLogoutRoutineAlreadyRunningArr: id<
        {
            issuerUri: string;
            clientId: string;
            subscribeToAutoLogoutCountdownTick: (
                next: (params: { secondsLeft: number | undefined }) => void
            ) => void;
        }[]
    >([]),
    has_exports_DPoP_registerGetAppServerDateNow_beenCalled: id<boolean>(false)
};

export type Exports_earlyInit = Exports_earlyInit.ShouldNotLoadApp | Exports_earlyInit.ShouldLoadApp;

export namespace Exports_earlyInit {
    export type ShouldNotLoadApp = {
        shouldLoadApp: false;
    };

    export type ShouldLoadApp = {
        shouldLoadApp: true;
        getEvtIframeAuthResponse: () => Evt<AuthResponse>;
        getRedirectAuthResponse: () =>
            | { authResponse: AuthResponse; clearAuthResponse: () => void }
            | { authResponse: undefined; clearAuthResponse?: never };
        enableRoutingCookie: boolean;
    };
}

export function registerExports_earlyInit(exports: Exports_earlyInit): void {
    globalContext.dExports_earlyInit.resolve(exports);
}

export type Exports_tokenSubstitution = {
    getTokensPlaceholders: (params: {
        configId: string;
        tokens: Exports_tokenSubstitution.Tokens;
    }) => Exports_tokenSubstitution.Tokens;
};

export namespace Exports_tokenSubstitution {
    export type Tokens = {
        accessToken: string;
        idToken: string;
        refreshToken?: string;
    };
}

export function registerExports_tokenSubstitution(exports: Exports_tokenSubstitution): void {
    globalContext.dExports_tokenSubstitution.resolve(exports);
}

export type Exports_DPoP = {
    isEnforced: boolean;
    createDPoPStore: (params: {
        implementation: "indexedDB" | "in memory";
        configId: string;
        clientId: string;
    }) => Exports_DPoP.DPoPStore;
    registerAccessTokenForDPoP: (params: {
        configId: string;
        accessToken: string;
        getServerDateNow: () => number;
    }) => void;
    registerGetAppServerDateNow: (params: {
        prGetAppServerDateNow: Promise<(() => number) | undefined>;
    }) => void;
};

export namespace Exports_DPoP {
    export type DPoPState = {
        keys: CryptoKeyPair;
        nonce?: string;
    };

    export type DPoPStore = {
        set: (key: string, value: DPoPState) => Promise<void>;
        get: (key: string) => Promise<DPoPState>;
        remove: (key: string) => Promise<DPoPState>;
        getAllKeys: () => Promise<string[]>;
    };
}

export function registerExports_DPoP(exports: Exports_DPoP): void {
    globalContext.dExports_DPoP.resolve(exports);
}

declare global {
    interface Window {
        "__oidc-spa_getIsFeatureEnabled":
            | ((params: {
                  feature: "auto logout" | "proactive token renewal";
                  issuerUri: string;
                  clientId: string;
              }) => boolean)
            | undefined;
    }
}

/** @see: https://docs.oidc-spa.dev/v/v10/usage */
export async function createOidc<User = undefined>(
    params: ParamsOfCreateOidc<User>
): Promise<Oidc<User>> {
    const releaseMutex = await globalContext.mutex.acquire();

    try {
        const exports_earlyInit = await (async () => {
            const timer = window.setTimeout(() => {
                console.warn(
                    [
                        "oidc-spa: Setup error.",
                        "oidcEarlyInit() wasn't called.",
                        "This is supposed to be handled by the oidc-spa Vite plugin",
                        "or manually in other environments."
                    ].join(" ")
                );
            }, 3_000);

            const exports_earlyInit = await globalContext.dExports_earlyInit.pr;

            window.clearTimeout(timer);

            return exports_earlyInit;
        })();

        if (!exports_earlyInit.shouldLoadApp) {
            return new Promise<never>(() => {});
        }

        for (const name of ["issuerUri", "clientId"] as const) {
            const value = params[name];
            if (!value) {
                throw new Error(
                    `oidc-spa: The parameter "${name}" is required, you provided: ${value}. (Forgot a .env variable?)`
                );
            }
        }

        const {
            issuerUri: issuerUri_params,
            clientId,
            debugLogs,
            __oidcProviderMetadata: oidcProviderMetadata_params,
            scopes: scopes_params,
            // NOTE: Evaluate now in case it's a getter, it needs to be stable.
            tokenParams,
            ...rest
        } = params;

        const issuerUri = toFullyQualifiedUrl({
            urlish: issuerUri_params,
            doAssertNoQueryParams: true,
            doOutputWithTrailingSlash: false,
            rootUrl_fullyQualified: window.location.origin
        });

        const oidcProviderMetadata =
            oidcProviderMetadata_params ?? (await fetchOidcProviderMetadata({ issuerUri }));

        const scopes = Array.from(new Set(["openid", ...(params.scopes ?? ["profile"])]));

        const response_mode = (() => {
            if (exports_earlyInit.enableRoutingCookie) {
                return "query";
            }
            return isKeycloak({ issuerUri: issuerUri }) &&
                oidcProviderMetadata?.response_modes_supported?.includes("fragment")
                ? "fragment"
                : "query";
        })();

        const { homeUrl, validRedirectUri } = getHomeUrlAndValidRedirectUri();

        const getAuthorizationParams = (():
            | ((params: { isNonInteractive: boolean }) => Record<string, string | string[] | undefined>)
            | undefined => {
            const propertyName = "authorizationParams";

            assert<typeof propertyName extends keyof ParamsOfCreateOidc<unknown> ? true : false>;

            const pd = Object.getOwnPropertyDescriptor(params, propertyName);

            if (pd === undefined) {
                return undefined;
            }

            if (pd.value === undefined) {
                return undefined;
            }

            return ({ isNonInteractive }) => {
                const authorizationParamsOrGetter = params[propertyName];

                assert(authorizationParamsOrGetter !== undefined);

                if (typeof authorizationParamsOrGetter !== "function") {
                    const authorizationParams = authorizationParamsOrGetter;
                    return authorizationParams;
                }
                const getAuthorizationParams = authorizationParamsOrGetter;

                return getAuthorizationParams({ isNonInteractive });
            };
        })();

        const configId_seed = (() => {
            const authorizationParams = (() => {
                if (oidcProviderMetadata === undefined) {
                    return undefined;
                }

                const { audience, resource } = getAuthorizationAudienceAndResourceParamsValues({
                    oidcProviderMetadata,
                    clientId,
                    validRedirectUri,
                    scopes,
                    response_mode,
                    transformAuthorizationUrl_paramOfCreateOidc: params.transformAuthorizationUrl,
                    getAuthorizationParams_paramsOfCreateOidc: getAuthorizationParams
                });

                if (audience === undefined && resource === undefined) {
                    return undefined;
                }

                const toPretty = (v: string[] | undefined) => {
                    if (v === undefined) {
                        return undefined;
                    }
                    if (v.length === 1) {
                        return v[0];
                    }
                    return v;
                };

                const authorizationParams = noUndefined({
                    audience: toPretty(audience),
                    resource: toPretty(resource)
                });

                if (Object.keys(authorizationParams).length === 0) {
                    return undefined;
                }

                return authorizationParams;
            })();

            return {
                issuerUri,
                clientId,
                scopes: scopes.filter(scope => scope !== "oidc"),
                authorizationParams,
                tokenParams: (() => {
                    if (tokenParams === undefined) {
                        return undefined;
                    }
                    if (Object.keys(noUndefined(tokenParams)).length === 0) {
                        return undefined;
                    }
                    return tokenParams;
                })(),
                disableDPoP: params.disableDPoP
            };
        })();

        const configId = fnv1aHashToHex(JSON.stringify(configId_seed));

        releaseMutex();

        const log = (() => {
            if (!debugLogs) {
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

        const { prOidcByConfigId } = globalContext;

        use_memoized_instance: {
            const prOidc = prOidcByConfigId.get(configId);

            if (prOidc === undefined) {
                break use_memoized_instance;
            }

            log?.(
                [
                    `createOidc was called again with the same config seed (${JSON.stringify(
                        configId_seed,
                        null,
                        2
                    )})`,
                    `Returning already existing instance.`
                ].join(" ")
            );

            return prOidc;
        }

        const dOidc = new Deferred<Oidc<any>>();

        prOidcByConfigId.set(configId, dOidc.pr);

        log?.(
            `createOidc v${VERSION} ${JSON.stringify(
                {
                    ...configId_seed,
                    validRedirectUri
                },
                null,
                2
            )}`
        );

        createOidc_nonMemoized<User>({
            params_forwarded: rest,
            params_preProcesses: {
                issuerUri,
                clientId,
                configId,
                getAuthorizationParams,
                tokenParams,
                oidcProviderMetadata,
                exports_earlyInit,
                homeUrl,
                validRedirectUri,
                response_mode,
                scopes,
                isFirstInstance: prOidcByConfigId.size === 1,
                log
            }
        }).then(
            oidc => {
                dOidc.resolve(oidc);
            },
            error => {
                //TODO: Make sure that the following invariant is enforced:
                // The consumer should be able to subscribe to this rejection
                // before we call this.
                // We want to avoid unavoidable unhandled rejection.
                // Like with createOidc({...}).catch(error => {}), the catch should
                // has been executed before the following line.
                dOidc.reject(error);
            }
        );

        return dOidc.pr;
    } finally {
        releaseMutex();
    }
}

export async function createOidc_nonMemoized<User>(params: {
    params_forwarded: Omit<
        ParamsOfCreateOidc<User>,
        | "issuerUri"
        | "clientId"
        | "debugLogs"
        | "authorizationParams"
        | "tokenParams"
        | "__oidcProviderMetadata"
        | "scopes"
    >;
    params_preProcesses: {
        issuerUri: string;
        clientId: string;
        configId: string;
        getAuthorizationParams:
            | ((params: { isNonInteractive: boolean }) => Record<string, string | string[] | undefined>)
            | undefined;
        tokenParams: Record<string, string | string[] | undefined> | undefined;
        oidcProviderMetadata: OidcProviderMetadata | undefined;
        exports_earlyInit: Exports_earlyInit.ShouldLoadApp;
        homeUrl: string;
        validRedirectUri: string;
        response_mode: "fragment" | "query";
        scopes: string[];
        isFirstInstance: boolean;
        log: typeof console.log | undefined;
    };
}): Promise<Oidc<User>> {
    const { params_forwarded, params_preProcesses } = params;
    const {
        sessionRestorationMethod = "auto",
        disableDPoP: disableDPoP_params = false,
        transformAuthorizationUrl,
        createUser,
        idleSessionLifetimeInSeconds,
        autoLogout_returnToUrl,
        warnUserSecondsBeforeAutoLogout = 30
    } = params_forwarded;

    const {
        exports_earlyInit,
        issuerUri,
        clientId,
        configId,
        getAuthorizationParams,
        tokenParams,
        oidcProviderMetadata,
        homeUrl,
        validRedirectUri,
        response_mode,
        scopes,
        isFirstInstance,
        log
    } = params_preProcesses;

    const { getEvtIframeAuthResponse, getRedirectAuthResponse, enableRoutingCookie } = exports_earlyInit;

    const { value: exports_tokenSubstitution } = globalContext.dExports_tokenSubstitution.getState();

    const { value: exports_DPoP } = globalContext.dExports_DPoP.getState();

    if (window.crypto.subtle === undefined) {
        log?.("window.crypto.subtle not present, lazily loading the WebCrypto fallback.");
        await loadWebCryptoFallback();
    }

    if (exports_tokenSubstitution !== undefined) {
        log?.(
            [
                "Token substitution successfully enabled.",
                "",
                "→ Tokens exposed to the application layer are unusable for resource server calls.",
                "→ They remain structurally valid JWTs, but their signature segment is replaced.",
                "→ Before any request leaves the app (fetch, XHR, WebSocket, beacon),",
                "   the real tokens are restored inside a fully hardened, sandboxed interceptor.",
                "",
                "This means that even with an XSS vulnerability or a compromised dependency,",
                "an attacker cannot extract valid tokens, unless they have also compromised",
                "your application's build pipeline."
            ].join("\n")
        );
    }

    const stateUrlParamValue_instance = generateOidcSpaBrandedStateUrlParamValue();

    const shouldEnableDPoP = (() => {
        if (disableDPoP_params) {
            log?.("DPoP explicitly disabled for this instance");
            return false;
        }

        if (exports_DPoP === undefined) {
            log?.("DPoP disabled, to enable it see: https://docs.oidc-spa.dev/features/dpop");
            return false;
        }

        if (oidcProviderMetadata === undefined) {
            return false;
        }

        const isSupported = (() => {
            const { dpop_signing_alg_values_supported } = oidcProviderMetadata;

            if (dpop_signing_alg_values_supported === undefined) {
                return false;
            }

            return dpop_signing_alg_values_supported.includes("ES256");
        })();

        if (!isSupported) {
            if (exports_DPoP.isEnforced) {
                throw new Error("oidc-spa: The IdP does not support DPoP");
            }

            log?.("DPoP disabled because it's not supported by the IdP");
        } else {
            log?.("DPoP enabled");
        }

        return isSupported;
    })();

    if (shouldEnableDPoP && !globalContext.has_exports_DPoP_registerGetAppServerDateNow_beenCalled) {
        assert(exports_DPoP !== undefined, "304294");

        exports_DPoP.registerGetAppServerDateNow({
            prGetAppServerDateNow: createGetAppServerDateNow({ urlToSendHeadRequestTo: homeUrl })
        });

        globalContext.has_exports_DPoP_registerGetAppServerDateNow_beenCalled = true;
    }

    const canUseIframe = (() => {
        switch (sessionRestorationMethod) {
            case "auto":
                break;
            case "foreground redirect":
                return false;
            case "iframe":
                return true;
            default:
                assert<Equals<typeof sessionRestorationMethod, never>>;
        }

        third_party_cookies: {
            if (oidcProviderMetadata === undefined) {
                return false;
            }

            const { authorization_endpoint } = oidcProviderMetadata;

            assert(
                authorization_endpoint !== undefined,
                "Missing authorization_endpoint on the provided __metadata"
            );

            const isOidcServerThirdPartyRelativeToApp = !getAreSameSite({
                url1: window.location.origin,
                url2: authorization_endpoint
            });

            if (!isOidcServerThirdPartyRelativeToApp) {
                break third_party_cookies;
            }

            const isLikelyDevServer = getIsLikelyDevServer();

            const domain_auth = new URL(authorization_endpoint).origin.split("//")[1];

            assert(domain_auth !== undefined, "33921384");

            const domain_here = window.location.origin.split("//")[1];

            let isWellKnownProviderDomain = false;
            let isIp = false;

            const suggestedDeployments = (() => {
                if (/^(?:\d{1,3}\.){3}\d{1,3}$|^\[?[A-Fa-f0-9:]+\]?$/.test(domain_auth)) {
                    isIp = true;
                    return [];
                }

                const baseDomain = (() => {
                    const segments = domain_auth.split(".");

                    if (segments.length >= 3) {
                        segments.shift();
                    }
                    return segments.join(".");
                })();

                {
                    const baseDomain_low = baseDomain.toLowerCase();

                    if (
                        baseDomain_low.includes("auth0") ||
                        baseDomain_low.includes("clerk") ||
                        baseDomain_low.includes("microsoft") ||
                        baseDomain_low.includes("okta") ||
                        baseDomain_low.includes("aws")
                    ) {
                        isWellKnownProviderDomain = true;
                        return [];
                    }
                }

                const baseUrl = new URL(homeUrl).pathname;

                return [
                    `myapp.${baseDomain}`,
                    baseDomain === domain_auth ? undefined : baseDomain,
                    `${baseDomain}/${baseUrl === "/" ? "dashboard" : baseUrl}`
                ].filter(x => x !== undefined);
            })();

            if (isLikelyDevServer) {
                log?.(
                    [
                        "Detected localhost environment.",
                        "\nWhen reloading while logged in, you will briefly see",
                        "some URL params appear in the address bar.",
                        "\nThis happens because session restore via iframe is disabled,",
                        "the browser treats your auth server as a third party.",
                        `\nAuth server: ${domain_auth}`,
                        `\nApp domain:  ${domain_here}`,
                        ...(() => {
                            if (isIp) {
                                return [];
                            }

                            if (isWellKnownProviderDomain) {
                                return [
                                    "\nYou seem to be using a well-known auth provider.",
                                    "Check your provider's docs, some allow configuring",
                                    `a your custom domain at least for the authorization endpoint.`,
                                    "\nIf configured, oidc-spa will restore sessions silently",
                                    "and improve the user experience."
                                ];
                            }

                            return [
                                "\nOnce deployed under the same root domain as your auth server,",
                                "oidc-spa will use iframes to restore sessions silently.",
                                "\nSuggested deployments:",
                                ...suggestedDeployments.map(d => `\n  • ${d}`)
                            ];
                        })(),
                        "\n\nMore info:",
                        "https://docs.oidc-spa.dev/v/v10/resources/third-party-cookies-and-session-restoration"
                    ].join(" ")
                );
            } else {
                log?.(
                    [
                        "Silent session restore via iframe is disabled.",
                        `\nAuth server: ${domain_auth}`,
                        `App domain:  ${domain_here}`,
                        "\nThey do not share the same scheme and root domain.",
                        ...(() => {
                            if (isIp) {
                                return [];
                            }

                            if (isWellKnownProviderDomain) {
                                return [
                                    "\nYou seem to be using a well-known auth provider.",
                                    "Check if you can configure a custom auth domain.",
                                    "\nIf so, oidc-spa can restore sessions silently",
                                    "and improve the user experience."
                                ];
                            }

                            return [
                                "\nTo improve the experience, here are some examples of deployment for your app:",
                                ...suggestedDeployments.map(d => `\n  • ${d}`)
                            ];
                        })(),
                        "\nMore info:",
                        "https://docs.oidc-spa.dev/v/v10/resources/third-party-cookies-and-session-restoration"
                    ].join(" ")
                );
            }

            return false;
        }

        return true;
    })();

    if (!canUseIframe) {
        notifyNewInstanceThatCantUseIframes();

        if (evtIsThereMoreThanOneInstanceThatCantUseIframes.current) {
            log?.(
                [
                    "More than one oidc instance can't use iframe",
                    "falling back to persisting tokens in session storage"
                ].join(" ")
            );
        }
    }

    const oidcClientTsUserManager = (() => {
        if (oidcProviderMetadata === undefined) {
            return createObjectThatThrowsIfAccessed<OidcClientTsUserManager>({
                debugMessage: "oidc-spa: Wrong assertion 43943"
            });
        }

        return new OidcClientTsUserManager({
            stateUrlParamValue: stateUrlParamValue_instance,
            authority: issuerUri,
            client_id: clientId,
            redirect_uri: validRedirectUri,
            silent_redirect_uri: validRedirectUri,
            post_logout_redirect_uri: validRedirectUri,
            response_mode,
            response_type: "code",
            scope: scopes.join(" "),
            userStore: new WebStorageStateStore({
                store: (() => {
                    if (canUseIframe) {
                        return new InMemoryWebStorage();
                    }

                    const storage = createLazySessionStorage({ storageId: configId });

                    if (evtIsThereMoreThanOneInstanceThatCantUseIframes.current) {
                        storage.persistCurrentStateAndSubsequentChanges();
                    } else {
                        evtIsThereMoreThanOneInstanceThatCantUseIframes.subscribe(() => {
                            storage.persistCurrentStateAndSubsequentChanges();
                        });
                    }

                    return storage;
                })()
            }),
            stateStore: new WebStorageStateStore({
                store: localStorage,
                prefix: STATE_STORE_KEY_PREFIX
            }),
            metadata: oidcProviderMetadata,
            dpop: (() => {
                if (!shouldEnableDPoP) {
                    return undefined;
                }

                assert(exports_DPoP !== undefined, "49240");

                return {
                    store: exports_DPoP.createDPoPStore({
                        implementation: hasLoadedWebCryptoFallback() ? "in memory" : "indexedDB",
                        configId,
                        clientId
                    })
                };
            })()
        });
    })();

    const evtInitializationOutcomeUserNotLoggedIn = createEvt<void>();

    const { loginOrStartAuthorization } = createLoginOrStartAuthorization({
        configId,
        oidcClientTsUserManager,
        transformAuthorizationUrl_paramOfCreateOidc: transformAuthorizationUrl,
        getAuthorizationParams_paramsOfCreateOidc: getAuthorizationParams,
        tokenParams,
        homeUrl,
        enableRoutingCookie,
        stateUrlParamValue_instance,
        evtInitializationOutcomeUserNotLoggedIn,
        log
    });

    const { loginSilent } = createLoginSilent({
        getEvtIframeAuthResponse,
        oidcClientTsUserManager,
        stateUrlParamValue_instance,
        configId,
        transformAuthorizationUrl_paramOfCreateOidc: transformAuthorizationUrl,
        getAuthorizationParams_paramsOfCreateOidc: getAuthorizationParams,
        tokenParams,
        log
    });

    const { getIsNewBrowserSession } = createGetIsNewBrowserSession({
        configId,
        evtInitializationOutcomeUserNotLoggedIn
    });

    const { completeLoginOrRefreshProcess } = await startLoginOrRefreshProcess();

    const resultOfLoginProcess = await (async (): Promise<
        | undefined
        | Error
        | {
              oidcClientTsUser: OidcClientTsUser;
              authorizationResult: Oidc.LoggedIn["authorizationResult"]; // Undefined is silent signin
              isRestoredFromSessionStorage: boolean;
          }
    > => {
        if (oidcProviderMetadata === undefined) {
            return (
                await import("./diagnostic")
            ).createWellKnownOidcConfigurationEndpointUnreachableInitializationError({
                issuerUri
            });
        }

        {
            const { isOnline } = getIsOnline();

            if (!isOnline) {
                log?.(
                    [
                        "The browser is not currently online so we proceed with initialization",
                        "without trying to restore the session."
                    ].join(" ")
                );
                return undefined;
            }
        }

        let errorAuthResponse_fromForegroundRedirect:
            | { error: string; error_description: string | undefined }
            | undefined = undefined;

        handle_redirect_auth_response: {
            let stateDataAndAuthResponse:
                | { stateData: StateData.Redirect; authResponse: AuthResponse }
                | undefined = undefined;

            {
                const { authResponse, clearAuthResponse } = getRedirectAuthResponse();

                if (authResponse === undefined) {
                    break handle_redirect_auth_response;
                }

                const stateData = getStateData({ stateUrlParamValue: authResponse.state });

                if (stateData === undefined) {
                    clearAuthResponse();
                    break handle_redirect_auth_response;
                }

                if (stateData.configId !== configId) {
                    break handle_redirect_auth_response;
                }

                assert(stateData.context === "redirect", "3229492");

                clearAuthResponse();

                stateDataAndAuthResponse = { stateData, authResponse };
            }

            if (stateDataAndAuthResponse === undefined) {
                break handle_redirect_auth_response;
            }

            const { stateData, authResponse } = stateDataAndAuthResponse;

            const reloadIfExplicitPageExtension = (): Promise<never> | void => {
                for (const extension of ["html", "htm", "php", "asp", "aspx"]) {
                    if (window.location.pathname.endsWith(`.${extension}`)) {
                        location.reload();
                        return new Promise<never>(() => {});
                    }
                }
            };

            switch (stateData.action) {
                case "login":
                    {
                        log?.(
                            `Handling login redirect auth response ${JSON.stringify(
                                {
                                    ...authResponse,
                                    ...(authResponse.code === undefined
                                        ? undefined
                                        : {
                                              code: authResponse.code.slice(0, 20) + "..."
                                          })
                                },
                                null,
                                2
                            )}`
                        );

                        const authResponseUrl = authResponseToUrl(authResponse);

                        clearRoutingCookie({ homeUrl, stateUrlParamValue: authResponse.state });

                        let oidcClientTsUser: OidcClientTsUser | undefined = undefined;

                        try {
                            oidcClientTsUser = await oidcClientTsUserManager.signinRedirectCallback(
                                authResponseUrl
                            );
                        } catch (error) {
                            try {
                                await oidcClientTsUserManager.removeUser();
                            } catch {}

                            assert(error instanceof Error, "741947");

                            if (isNetworkError(error)) {
                                return (
                                    await import("./diagnostic")
                                ).createFailedToFetchTokenEndpointInitializationError({
                                    clientId,
                                    issuerUri
                                });
                            }

                            if (error.message === "Invalid client or Invalid client credentials") {
                                return (
                                    await import("./diagnostic")
                                ).createInvalidClientCredentialsInitializationError({
                                    clientId,
                                    issuerUri
                                });
                            }

                            if (authResponse.error !== undefined) {
                                log?.(`The auth server responded with: ${authResponse.error}`);
                                if (!stateData.isNonInteractive) {
                                    errorAuthResponse_fromForegroundRedirect = {
                                        error: authResponse.error,
                                        error_description: authResponse.error_description || undefined
                                    };
                                }
                                break handle_redirect_auth_response;
                            }

                            return error;
                        }

                        notifyOtherTabsOfLogin({ configId });

                        if (stateData.returnToUrl_external !== undefined) {
                            window.location.replace(stateData.returnToUrl_external);
                            await new Promise<never>(() => {});
                        }

                        await reloadIfExplicitPageExtension();

                        return {
                            oidcClientTsUser,
                            isRestoredFromSessionStorage: false,
                            authorizationResult: {
                                authorizationParams: stateData.authorizationParams,
                                response: Object.fromEntries(
                                    Object.entries(authResponse)
                                        .map(([name, value]) => {
                                            if (
                                                name === "state" ||
                                                name === "session_state" ||
                                                name === "iss" ||
                                                name === "code"
                                            ) {
                                                return undefined;
                                            }

                                            if (value === undefined) {
                                                return undefined;
                                            }

                                            return [name, value];
                                        })
                                        .filter(entry => entry !== undefined)
                                )
                            }
                        };
                    }
                    break;
                case "logout":
                    {
                        log?.("Handling logout redirect auth response", authResponse);

                        const authResponseUrl = authResponseToUrl(authResponse);

                        try {
                            await oidcClientTsUserManager.signoutRedirectCallback(authResponseUrl);
                        } catch {}

                        notifyOtherTabsOfLogout({
                            configId,
                            sessionId: stateData.sessionId
                        });

                        if (stateData.returnToUrl_external !== undefined) {
                            window.location.replace(stateData.returnToUrl_external);
                            await new Promise<never>(() => {});
                        }

                        await reloadIfExplicitPageExtension();

                        // NOTE: The user is no longer logged in.
                        return undefined;
                    }
                    break;
                default:
                    assert<Equals<typeof stateData, never>>(false);
            }
        }

        restore_from_session_storage: {
            if (canUseIframe) {
                break restore_from_session_storage;
            }

            if (!evtIsThereMoreThanOneInstanceThatCantUseIframes.current) {
                break restore_from_session_storage;
            }

            let oidcClientTsUser: OidcClientTsUser | null;

            try {
                oidcClientTsUser = await oidcClientTsUserManager.getUser();
            } catch {
                // NOTE: Not sure if it can throw, but let's be safe.
                oidcClientTsUser = null;
                try {
                    await oidcClientTsUserManager.removeUser();
                } catch {}
            }

            if (oidcClientTsUser === null) {
                break restore_from_session_storage;
            }

            log?.("Session was restored from session storage");

            return {
                oidcClientTsUser,
                authorizationResult: undefined,
                isRestoredFromSessionStorage: true
            };
        }

        silent_login_if_possible_and_auto_login: {
            const persistedAuthState = getPersistedAuthState({ configId });

            if (persistedAuthState === "explicitly logged out") {
                log?.("Skipping session restoration completely, the user is explicitly logged out.");
                break silent_login_if_possible_and_auto_login;
            }

            let oidcClientTsUser: OidcClientTsUser | undefined = undefined;

            actual_silent_signin: {
                if (!canUseIframe) {
                    log?.("Skipping session restoration via iframe (can't use iframe)");
                    break actual_silent_signin;
                }

                log?.("Performing session restoration via iframe (silent signin)");

                const result_loginSilent = await loginSilent();

                assert(result_loginSilent.outcome !== "token refreshed using refresh token", "876995");
                assert(
                    result_loginSilent.outcome !== "got error auth response using refresh token",
                    "876996"
                );

                if (
                    result_loginSilent.outcome === "timeout" ||
                    result_loginSilent.outcome === "other error"
                ) {
                    const { authorization_endpoint } = oidcProviderMetadata;

                    assert(authorization_endpoint !== undefined, "39447394");

                    return (await import("./diagnostic")).createIframeTimeoutInitializationError({
                        redirectUri: validRedirectUri,
                        clientId,
                        issuerUri,
                        authorizationEndpointUrl: authorization_endpoint
                    });
                }

                assert<Equals<typeof result_loginSilent.outcome, "got auth response from iframe">>;

                const { authResponse: authResponse_iframe } = result_loginSilent;

                log?.(
                    `Silent signin auth response ${JSON.stringify(
                        {
                            ...authResponse_iframe,
                            ...(authResponse_iframe.code === undefined
                                ? undefined
                                : {
                                      code: authResponse_iframe.code.slice(0, 20) + "..."
                                  })
                        },
                        null,
                        2
                    )}`
                );

                clearRoutingCookie({ homeUrl, stateUrlParamValue: authResponse_iframe.state });

                try {
                    oidcClientTsUser = await oidcClientTsUserManager.signinRedirectCallback(
                        authResponseToUrl(authResponse_iframe)
                    );
                } catch (error) {
                    assert(error instanceof Error, "433344");

                    if (isNetworkError(error)) {
                        return (
                            await import("./diagnostic")
                        ).createFailedToFetchTokenEndpointInitializationError({
                            clientId,
                            issuerUri
                        });
                    }

                    if (error.message === "Invalid client or Invalid client credentials") {
                        return (
                            await import("./diagnostic")
                        ).createInvalidClientCredentialsInitializationError({
                            clientId,
                            issuerUri
                        });
                    }

                    if (authResponse_iframe.error === undefined) {
                        return error;
                    }
                }
            }

            foreground_redirect: {
                if (oidcClientTsUser !== undefined) {
                    break foreground_redirect;
                }

                if (persistedAuthState !== "logged in") {
                    break foreground_redirect;
                }

                if (!isFirstInstance) {
                    // NOTE: There is usually one "main" instance that represent the user login state
                    // and there can be some other instances instanciated later to get tokens to talk
                    // to other API.
                    // Anyway, if it's not the first instance, returning after a forground authorization
                    // to the href that has been captured during early init can very much be seen as an
                    // undesirable behavior. It's best to not restore the session.
                    break foreground_redirect;
                }

                log?.("Performing session restoration (or autoLogin) with foreground redirect");

                completeLoginOrRefreshProcess();

                ensureNonBlankPaint();

                await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                    prUnlock:
                        getPrSafelyRestoredFromBfCacheAfterLoginBackNavigationOrInitializationError()
                });

                await loginOrStartAuthorization({
                    action: "login",
                    doForceReloadOnBfCache: true,
                    returnToUrl: toFullyQualifiedUrl({
                        urlish: getRootRelativeOriginalLocationHref_earlyInit(),
                        doAssertNoQueryParams: false,
                        rootUrl_fullyQualified: window.location.origin
                    }),
                    doNavigateBackToLastPublicUrlIfTheTheUserNavigateBack: true,
                    transformAuthorizationUrl_paramOfLoginOrStartAuthorization: undefined,
                    authorizationParams_paramOfLoginOrStartAuthorization: undefined,
                    interaction: "ensure no interaction",
                    preRedirectHook: () => {
                        persistAuthState({ configId, state: undefined });
                    }
                });
            }

            if (oidcClientTsUser === undefined) {
                break silent_login_if_possible_and_auto_login;
            }

            log?.("Successful session restoration via iframe (silent signin)");

            return {
                oidcClientTsUser,
                authorizationResult: undefined,
                isRestoredFromSessionStorage: false
            };
        }

        if (errorAuthResponse_fromForegroundRedirect !== undefined) {
            return new OidcInitializationError({
                authResponse: errorAuthResponse_fromForegroundRedirect
            });
        }

        return undefined;
    })();

    completeLoginOrRefreshProcess();

    await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
        prUnlock: Promise.resolve()
    });

    const oidc_common: Oidc.Common = {
        issuerUri,
        clientId,
        validRedirectUri
    };

    not_loggedIn_case: {
        if (!(resultOfLoginProcess instanceof Error) && resultOfLoginProcess !== undefined) {
            break not_loggedIn_case;
        }

        evtInitializationOutcomeUserNotLoggedIn.post();

        if (getPersistedAuthState({ configId }) !== "explicitly logged out") {
            persistAuthState({ configId, state: undefined });
        }

        const oidc_notLoggedIn: Oidc.NotLoggedIn = (() => {
            log?.("User not logged in");

            const initializationError = (() => {
                if (!(resultOfLoginProcess instanceof Error)) {
                    return undefined;
                }

                const error = resultOfLoginProcess;

                const initializationError =
                    error instanceof OidcInitializationError
                        ? error
                        : new OidcInitializationError({
                              isAuthServerLikelyDown: false,
                              messageOrCause: error
                          });

                console.error(initializationError);

                return initializationError;
            })();

            return id<Oidc.NotLoggedIn>({
                ...oidc_common,
                isUserLoggedIn: false,
                login: async ({
                    doesCurrentHrefEnforceLogin,
                    returnToUrl = window.location.href,
                    authorizationParams,
                    transformAuthorizationUrl
                }) => {
                    await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                        prUnlock:
                            getPrSafelyRestoredFromBfCacheAfterLoginBackNavigationOrInitializationError()
                    });

                    if (!canUseIframe) {
                        log?.(
                            [
                                "IMPORTANT DEBUG INFO:",
                                "\nWe are about to redirect to your Identity Provider (IdP).",
                                "\nIf you see an 'Invalid Redirect URI' error on the IdP page, make sure you've added:",
                                `\n${validRedirectUri}`,
                                "\nto the list of valid redirect URIs in your IdP configuration.",
                                "\nIf you see a 'Client not found' error make sure you've created the flowing OIDC client:",
                                `\n${clientId}`
                            ].join(" ")
                        );
                    }

                    return loginOrStartAuthorization({
                        action: "login",
                        doNavigateBackToLastPublicUrlIfTheTheUserNavigateBack:
                            doesCurrentHrefEnforceLogin,
                        doForceReloadOnBfCache: false,
                        returnToUrl,
                        authorizationParams_paramOfLoginOrStartAuthorization: authorizationParams,
                        transformAuthorizationUrl_paramOfLoginOrStartAuthorization:
                            transformAuthorizationUrl,
                        interaction:
                            getPersistedAuthState({ configId }) === "explicitly logged out"
                                ? "ensure interaction"
                                : "directly redirect if active session show login otherwise",
                        preRedirectHook: undefined
                    });
                },
                initializationError
            });
        })();

        {
            const { prOtherTabLogin } = getPrOtherTabLogin({
                configId
            });

            prOtherTabLogin.then(async () => {
                log?.(`Other tab has logged in, reloading this tab`);

                await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                    prUnlock: new Promise<never>(() => {})
                });

                window.location.reload();
            });
        }

        return oidc_notLoggedIn;
    }

    log?.("User is logged in");

    assert(oidcProviderMetadata !== undefined, "30483403");

    const { oidcClientTsUserToTokens } = createOidcClientTsUserToTokens({
        configId,
        exports_DPoP: shouldEnableDPoP ? exports_DPoP : undefined,
        exports_tokenSubstitution,
        validRedirectUri,
        log
    });

    let currentTokens = await oidcClientTsUserToTokens({
        oidcClientTsUser: resultOfLoginProcess.oidcClientTsUser,
        currentGetServerDateNow: undefined
    });

    const onTokenChanges = new Set<(tokens: OidcTokens) => void>();

    let prOngoingTokenRenewal: Promise<void> | undefined = undefined;

    let returnToUrl_ifForgroundRedirectRequiredForRenewTokens: string | undefined = undefined;

    const { renewTokens } = (() => {
        // NOTE: Cannot throw (or if it does it's our fault)
        async function renewTokens_nonMutexed() {
            const fallbackToForegroundRedirect = async (): Promise<never> => {
                persistAuthState({ configId, state: undefined });

                await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                    prUnlock: new Promise<never>(() => {})
                });

                try {
                    await loginOrStartAuthorization({
                        action: "login",
                        returnToUrl:
                            returnToUrl_ifForgroundRedirectRequiredForRenewTokens ??
                            window.location.href,
                        doForceReloadOnBfCache: true,
                        authorizationParams_paramOfLoginOrStartAuthorization: undefined,
                        transformAuthorizationUrl_paramOfLoginOrStartAuthorization: undefined,
                        doNavigateBackToLastPublicUrlIfTheTheUserNavigateBack: true,
                        interaction: "directly redirect if active session show login otherwise",
                        preRedirectHook: undefined
                    });
                } catch (error) {
                    if (!(error instanceof OidcInitializationError)) {
                        throw error;
                    }

                    console.warn(
                        [
                            "oidc-spa: Failing to start authorization: ",
                            `${error.message}\n`,
                            "This is an unrecoverable error reloading the current page."
                        ].join(" ")
                    );

                    const { isOnline, prOnline } = getIsOnline();

                    if (!isOnline) {
                        log?.(
                            "Browser is currently offline, waiting for it to come back online to reload"
                        );
                        await prOnline;
                    }

                    window.location.reload();

                    await new Promise<never>(() => {});
                }
                assert(false, "136134");
            };

            if (!currentTokens.hasRefreshToken && !canUseIframe) {
                log?.(
                    [
                        "Unable to refresh tokens without a full app reload,",
                        "because no refresh token is available",
                        "and your app setup prevents silent sign-in via iframe.",
                        "Our only option to refresh tokens is to call `window.location.reload()`"
                    ].join(" ")
                );

                await fallbackToForegroundRedirect();

                assert(false, "136135");
            }

            log?.("Renewing tokens");

            const { completeLoginOrRefreshProcess } = await startLoginOrRefreshProcess();

            const result_loginSilent = await loginSilent();

            if (result_loginSilent.outcome === "timeout") {
                log?.(
                    [
                        `Silent refresh of the token failed the iframe didn't post a response (timeout).`,
                        `This isn't recoverable, reloading the page.`
                    ].join(" ")
                );
                window.location.reload();
                await new Promise<never>(() => {});
                assert(false);
            }

            const clearPersistedTokensIfSessionStorageIfAny = () => {
                let hasRemoved = false;

                for (let i = sessionStorage.length - 1; i >= 0; i--) {
                    const key = sessionStorage.key(i);
                    assert(key !== null, "323303");
                    if (key.startsWith(SESSION_STORAGE_GLOBAL_PREFIX)) {
                        hasRemoved = true;
                        sessionStorage.removeItem(key);
                    }
                }

                if (hasRemoved) {
                    log?.("The persisted session in sessionStorage was probably no longer valid");
                }
            };

            let oidcClientTsUser: OidcClientTsUser;

            switch (result_loginSilent.outcome) {
                case "token refreshed using refresh token":
                    {
                        log?.("Refresh token used");
                        oidcClientTsUser = result_loginSilent.oidcClientTsUser;
                    }
                    break;
                case "got error auth response using refresh token":
                case "other error":
                    {
                        switch (result_loginSilent.outcome) {
                            case "got error auth response using refresh token":
                                {
                                    const { authResponse } = result_loginSilent;

                                    log?.(
                                        [
                                            "Got error response trying to refresh tokens using the refresh token,",
                                            "token endpoint response:",
                                            JSON.stringify(authResponse, null, 2)
                                        ].join(" ")
                                    );
                                }
                                break;
                            case "other error":
                                {
                                    const { error } = result_loginSilent;

                                    log?.(
                                        `Got an unexpected error trying to refresh token: ${error.message}`
                                    );
                                }
                                break;
                            default:
                                assert<Equals<typeof result_loginSilent, never>>(false);
                                break;
                        }

                        clearPersistedTokensIfSessionStorageIfAny();

                        completeLoginOrRefreshProcess();

                        await fallbackToForegroundRedirect();

                        assert(false, "136135");
                    }
                    break;
                case "got auth response from iframe":
                    {
                        const { authResponse } = result_loginSilent;

                        clearRoutingCookie({ homeUrl, stateUrlParamValue: authResponse.state });

                        const authResponse_error = authResponse.error;

                        if (authResponse_error === undefined) {
                            log?.(
                                [
                                    "Tokens refreshed using iframe, authorization endpoint response: ",
                                    JSON.stringify(authResponse, null, 2)
                                ].join(" ")
                            );
                        } else {
                            log?.(
                                [
                                    "Got error response trying to refresh tokens using iframe,",
                                    "Authorization endpoint response:",
                                    JSON.stringify(authResponse, null, 2)
                                ].join(" ")
                            );
                        }

                        let oidcClientTsUser_scope: OidcClientTsUser | undefined = undefined;

                        try {
                            oidcClientTsUser_scope =
                                await oidcClientTsUserManager.signinRedirectCallback(
                                    authResponseToUrl(authResponse)
                                );
                        } catch (error) {
                            console.error(error);
                        }

                        if (oidcClientTsUser_scope === undefined) {
                            clearPersistedTokensIfSessionStorageIfAny();

                            completeLoginOrRefreshProcess();

                            if (authResponse_error === undefined) {
                                console.warn(
                                    [
                                        "oidc-spa: Error while echanging code for token",
                                        "in the token renewal process. This isn't recoverable",
                                        "starting a new authorization with redirect."
                                    ].join(" ")
                                );
                            } else {
                                log?.(
                                    [
                                        "The user is probably not logged in anymore,",
                                        "need to redirect to login pages"
                                    ].join(" ")
                                );
                            }

                            await fallbackToForegroundRedirect();

                            assert(false, "136135");
                        }

                        oidcClientTsUser = oidcClientTsUser_scope;
                    }
                    break;
                default:
                    assert<Equals<typeof result_loginSilent, never>>(false);
                    break;
            }

            currentTokens = await oidcClientTsUserToTokens({
                oidcClientTsUser,
                currentGetServerDateNow: currentTokens.getServerDateNow
            });

            if (getPersistedAuthState({ configId }) !== undefined) {
                persistAuthState({
                    configId,
                    state: {
                        stateDescription: "logged in",
                        refreshTokenExpirationTime: currentTokens.refreshTokenExpirationTime,
                        serverDateNow: currentTokens.getServerDateNow(),
                        idleSessionLifetimeInSeconds
                    }
                });
            }

            Array.from(onTokenChanges).forEach(onTokenChange => onTokenChange(currentTokens));

            completeLoginOrRefreshProcess();
        }

        const renewTokens: Oidc.LoggedIn["renewTokens"] = () => {
            if (prOngoingTokenRenewal !== undefined) {
                return prOngoingTokenRenewal;
            }

            prOngoingTokenRenewal = renewTokens_nonMutexed();

            prOngoingTokenRenewal.then(() => {
                prOngoingTokenRenewal = undefined;
            });

            return prOngoingTokenRenewal;
        };

        return { renewTokens };
    })();

    const { getUser, subscribeToUserChange, refreshUser } = createGetUser<User>({
        createUser,
        evtTokensChange: (() => {
            const evtTokensChange = createEvt<void>();

            onTokenChanges.add(() => {
                evtTokensChange.post();
            });

            return evtTokensChange;
        })(),
        getTokens: (): Promise<OidcTokens> => oidc_loggedIn.getTokens(),
        issuerUri,
        clientId,
        validRedirectUri,
        oidcProviderMetadata,
        renewTokens
    });

    detect_useless_idleSessionLifetimeInSeconds: {
        if (idleSessionLifetimeInSeconds === undefined) {
            break detect_useless_idleSessionLifetimeInSeconds;
        }

        if (idleSessionLifetimeInSeconds <= 30) {
            throw new Error(
                [
                    `oidc-spa: Setting idleSessionLifetimeInSeconds to anything bellow 5 minutes (300)`,
                    `is probably a misunderstanding of what this parameter does.`,
                    `See: https://docs.oidc-spa.dev/v/v10/auto-logout`
                ].join(" ")
            );
        }

        if (currentTokens.refreshTokenExpirationTime === undefined) {
            break detect_useless_idleSessionLifetimeInSeconds;
        }

        console.warn(
            [
                "oidc-spa: You've specified idleSessionLifetimeInSeconds,",
                "but your auth server issues a refresh_token with a known expiration time.",
                "idleSessionLifetimeInSeconds should only be used as a fallback",
                "for auth servers that don't specify when an inactive session expires.",
                "The auth server, not your code, is the source of truth.",
                "See: https://docs.oidc-spa.dev/v/v10/auto-logout"
            ].join(" ")
        );
    }

    {
        if (getPersistedAuthState({ configId }) !== undefined) {
            persistAuthState({ configId, state: undefined });
        }

        if (!canUseIframe) {
            persistAuthState({
                configId,
                state: {
                    stateDescription: "logged in",
                    refreshTokenExpirationTime: currentTokens.refreshTokenExpirationTime,
                    serverDateNow: currentTokens.getServerDateNow(),
                    idleSessionLifetimeInSeconds
                }
            });
        }
    }

    const autoLogoutCountdownTickCallbacks = new Set<
        (params: { secondsLeft: number | undefined }) => void
    >();

    const { sid: sessionId, sub: subjectId } = currentTokens.idTokenClaims;

    assert(subjectId !== undefined, "The 'sub' claim is missing from the id token");
    assert(sessionId === undefined || typeof sessionId === "string");

    let wouldHaveAutoLoggedOutIfBrowserWasOnline = false;

    const callLogoutWithConfiguredAutoLogoutReturnToUrl = async (): Promise<never> =>
        oidc_loggedIn.logout({
            returnToUrl:
                typeof autoLogout_returnToUrl === "function"
                    ? await autoLogout_returnToUrl()
                    : autoLogout_returnToUrl
        });

    const oidc_loggedIn = id<Oidc.LoggedIn<User>>({
        ...oidc_common,
        isUserLoggedIn: true,
        getTokens: async params_getTokens => {
            if (wouldHaveAutoLoggedOutIfBrowserWasOnline) {
                await callLogoutWithConfiguredAutoLogoutReturnToUrl();
                assert(false);
            }

            recursion: {
                const doEnterRecurstion = (() => {
                    if (params_getTokens === undefined) {
                        return false;
                    }

                    const { returnToUrl, ...rest } = params_getTokens;

                    if (Object.keys(rest).length === 0) {
                        return false;
                    }

                    return true;
                })();

                if (!doEnterRecurstion) {
                    break recursion;
                }

                assert(params_getTokens !== undefined, "322933");

                const oidc = await createOidc({
                    issuerUri,
                    clientId,
                    __oidcProviderMetadata: oidcProviderMetadata,
                    autoLogout_returnToUrl,
                    debugLogs: log !== undefined,
                    disableDPoP: (() => {
                        if (params_getTokens.disableDPoP !== undefined) {
                            return params_getTokens.disableDPoP || undefined;
                        }
                        return disableDPoP_params || undefined;
                    })(),
                    idleSessionLifetimeInSeconds,
                    sessionRestorationMethod,
                    scopes: params_getTokens.scopes ?? scopes,
                    tokenParams: {
                        ...tokenParams,
                        ...params_getTokens.tokenParams
                    },
                    authorizationParams: getAuthorizationParams,
                    transformAuthorizationUrl: ({ authorizationUrl, isNonInteractive }) => {
                        let authorizationUrl_modified = authorizationUrl;
                        if (transformAuthorizationUrl !== undefined) {
                            authorizationUrl_modified = transformAuthorizationUrl({
                                authorizationUrl: authorizationUrl_modified,
                                isNonInteractive
                            });
                        }
                        if (params_getTokens.authorizationParams !== undefined) {
                            for (const [name, valueOrValues] of Object.entries(
                                params_getTokens.authorizationParams
                            )) {
                                if (valueOrValues === undefined) {
                                    continue;
                                }
                                authorizationUrl_modified = addOrUpdateSearchParam({
                                    url: authorizationUrl_modified,
                                    encodeMethod: "www-form",
                                    ifAlreadyPresent: "replace all by new values",
                                    name,
                                    values:
                                        typeof valueOrValues === "string"
                                            ? [valueOrValues]
                                            : valueOrValues
                                });
                            }
                        }
                        return authorizationUrl_modified;
                    }
                });

                const returnToUrl = params_getTokens.returnToUrl ?? window.location.href;

                if (!oidc.isUserLoggedIn) {
                    throw_error: {
                        if (oidc.initializationError === undefined) {
                            break throw_error;
                        }

                        if (
                            oidc.initializationError.authResponse !== undefined &&
                            oidc.initializationError.authResponse.error ===
                                "unmet_authentication_requirements"
                        ) {
                            break throw_error;
                        }

                        throw oidc.initializationError;
                    }

                    await oidc.login({
                        doesCurrentHrefEnforceLogin: true,
                        returnToUrl
                    });
                    assert(false, "3022392");
                }

                return oidc.getTokens({ returnToUrl });
            }

            if (prOngoingTokenRenewal === undefined) {
                // NOTE: Give a chance to renewOnLocalTimeShift to do it's job
                await new Promise<void>(resolve => setTimeout(resolve, 0));
            } else {
                returnToUrl_ifForgroundRedirectRequiredForRenewTokens = params_getTokens?.returnToUrl;
                await prOngoingTokenRenewal;
            }

            renew_tokens: {
                {
                    const msBeforeExpirationOfTheAccessToken =
                        currentTokens.accessTokenExpirationTime - currentTokens.getServerDateNow();

                    if (msBeforeExpirationOfTheAccessToken > 30_000) {
                        break renew_tokens;
                    }
                }

                {
                    const msElapsedSinceCurrentTokenWereIssued =
                        currentTokens.getServerDateNow() - currentTokens.issuedAtTime;

                    if (msElapsedSinceCurrentTokenWereIssued < 5_000) {
                        break renew_tokens;
                    }
                }

                await oidc_loggedIn.renewTokens();
            }

            returnToUrl_ifForgroundRedirectRequiredForRenewTokens = undefined;

            return currentTokens;
        },
        getAccessToken: async (params): Promise<string> => {
            const { accessToken } = await oidc_loggedIn.getTokens(params);
            return accessToken;
        },
        logout: async ({ returnToUrl = homeUrl } = {}) => {
            if (globalContext.hasLogoutBeenCalled) {
                log?.("logout() has already been called, ignoring the call");
                return new Promise<never>(() => {});
            }

            globalContext.hasLogoutBeenCalled = true;

            const { rootRelativeReturnToUrl, returnToUrl_external } = (() => {
                const returnToUrl_fullyQualified = toFullyQualifiedUrl({
                    urlish: returnToUrl,
                    doAssertNoQueryParams: false,
                    rootUrl_fullyQualified: homeUrl
                });

                log?.(`Post logout return URL: ${returnToUrl_fullyQualified}`);

                const isDeepLink = getIsDeepLink({
                    fullyQualifiedUrl: returnToUrl_fullyQualified,
                    relativeTo_fullyQualified: homeUrl
                });

                if (isDeepLink) {
                    return {
                        rootRelativeReturnToUrl: deepLinkToRootRelativeUrl({
                            fullyQualifiedDeepLinkUrl: returnToUrl_fullyQualified
                        }),
                        returnToUrl_external: undefined
                    };
                } else {
                    return {
                        rootRelativeReturnToUrl: deepLinkToRootRelativeUrl({
                            fullyQualifiedDeepLinkUrl: homeUrl
                        }),
                        returnToUrl_external: returnToUrl_fullyQualified
                    };
                }
            })();

            await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                prUnlock: new Promise<never>(() => {})
            });

            if (!oidcProviderMetadata.end_session_endpoint) {
                log?.("No end session endpoint, managing logging state locally");

                persistAuthState({ configId, state: { stateDescription: "explicitly logged out" } });

                try {
                    await oidcClientTsUserManager.removeUser();
                } catch {
                    // NOTE: Not sure if it can throw
                }

                notifyOtherTabsOfLogout({
                    configId,
                    sessionId
                });

                window.location.href = returnToUrl_external ?? rootRelativeReturnToUrl;

                return new Promise<never>(() => {});
            }

            log?.(
                [
                    "IMPORTANT DEBUG INFO:",
                    "\nWe are about to redirect to your Identity Provider (IdP).",
                    "\nIf you see an 'Invalid Redirect URI' error on the IdP page, make sure you've added:",
                    `\n${validRedirectUri}`,
                    "\nto the list of valid post logout redirect URIs in your IdP configuration."
                ].join(" ")
            );

            window.addEventListener("pageshow", event => {
                if (!event.persisted) {
                    return;
                }
                location.reload();
            });

            if (enableRoutingCookie) {
                setRoutingCookie({
                    homeUrl,
                    stateUrlParamValue_instance,
                    routingCookie: {
                        rootRelativeReturnToUrl
                    }
                });
            }

            try {
                await oidcClientTsUserManager.signoutRedirect({
                    state: id<StateData.Redirect>({
                        configId,
                        context: "redirect",
                        rootRelativeReturnToUrl,
                        returnToUrl_external,
                        action: "logout",
                        sessionId,
                        isNonInteractive: true
                    }),
                    redirectMethod: "assign"
                });
            } catch (error) {
                assert(false, `signoutRedirect() is not expected to throw but it did: ${String(error)}`);
            }

            return new Promise<never>(() => {});
        },
        renewTokens,
        subscribeToTokensChange: onTokenChange => {
            onTokenChanges.add(onTokenChange);

            const unsubscribeFromTokensChange = () => {
                onTokenChanges.delete(onTokenChange);
            };

            return {
                unsubscribe: unsubscribeFromTokensChange,
                unsubscribeFromTokensChange
            };
        },
        subscribeToAutoLogoutState: next => {
            const tickCallback = (params: { secondsLeft: number | undefined }) => {
                const { secondsLeft } = params;
                if (secondsLeft === undefined) {
                    next({
                        shouldDisplayWarning: false
                    });
                    return;
                }
                if (secondsLeft > warnUserSecondsBeforeAutoLogout) {
                    return;
                }
                next({
                    shouldDisplayWarning: true,
                    secondsLeftBeforeAutoLogout: secondsLeft,
                    resetAutoLogoutCountdown
                });
            };

            autoLogoutCountdownTickCallbacks.add(tickCallback);

            const unsubscribeFromAutoLogoutState = () => {
                autoLogoutCountdownTickCallbacks.delete(tickCallback);
            };

            return { unsubscribeFromAutoLogoutState };
        },
        startAuthorization: ({
            returnToUrl = window.location.href,
            authorizationParams,
            transformAuthorizationUrl
        } = {}) =>
            loginOrStartAuthorization({
                action: "start authorization",
                returnToUrl,
                authorizationParams_paramOfLoginOrStartAuthorization: authorizationParams,
                transformAuthorizationUrl_paramOfLoginOrStartAuthorization: transformAuthorizationUrl
            }),
        authorizationResult: resultOfLoginProcess.authorizationResult,
        isNewBrowserSession: (() => {
            const value = getIsNewBrowserSession({ subjectId });

            log?.(`isNewBrowserSession: ${value}`);

            return value;
        })(),
        getUser,
        subscribeToUserChange,
        refreshUser
    });

    if (resultOfLoginProcess.isRestoredFromSessionStorage) {
        await oidc_loggedIn.getTokens();
    }

    {
        const { prOtherTabLogout } = getPrOtherTabLogout({
            configId,
            sessionId
        });

        prOtherTabLogout.then(async () => {
            log?.(`Other tab has logged out, refreshing current tab`);

            await waitForAllOtherOngoingLoginOrRefreshProcessesToComplete({
                prUnlock: new Promise<never>(() => {})
            });

            location.reload();
        });
    }

    // NOTE: Pessimistic renewal of token on potential clock adjustment.
    (function renewOnLocalTimeShift() {
        // NOTE: If we can't confidently silently refresh tokens we won't risk reloading
        // the page just to cover the local time drift edge case.
        if (!currentTokens.hasRefreshToken && !canUseIframe) {
            return;
        }

        const CHECK_DELAY_MS = 5_000;
        const DRIFT_THRESHOLD_MS = 1_000;

        // NOTE: performance.now() is monotonic and not subject to system clock changes,
        // so the difference between Date.now() and performance.now() lets us detect
        // local clock adjustments even if timers are throttled in background tabs.
        const getClockOffset = () => Date.now() - performance.now();

        let referenceClockOffset = getClockOffset();
        let timer: ReturnType<typeof setTimeout> | undefined = undefined;

        const scheduleCheck = () => {
            timer = setTimeout(async () => {
                const currentClockOffset = getClockOffset();

                if (Math.abs(currentClockOffset - referenceClockOffset) > DRIFT_THRESHOLD_MS) {
                    log?.("Renewing token now as local time might have shifted");

                    const getAppServerDateNow = await createGetAppServerDateNow({
                        urlToSendHeadRequestTo: validRedirectUri
                    });
                    currentTokens.getServerDateNow = getAppServerDateNow ?? (() => Date.now());

                    if (shouldEnableDPoP) {
                        assert(exports_DPoP !== undefined, "32932");

                        exports_DPoP.registerAccessTokenForDPoP({
                            configId,
                            accessToken: currentTokens.accessToken,
                            getServerDateNow: currentTokens.getServerDateNow
                        });
                    }

                    oidc_loggedIn.renewTokens();
                    return;
                }

                referenceClockOffset = currentClockOffset;
                scheduleCheck();
            }, CHECK_DELAY_MS);
        };

        scheduleCheck();

        const { unsubscribeFromTokensChange } = oidc_loggedIn.subscribeToTokensChange(() => {
            if (timer !== undefined) {
                clearTimeout(timer);
            }
            unsubscribeFromTokensChange();
            renewOnLocalTimeShift();
        });
    })();

    (function scheduleTokenRefreshToKeepSessionAlive() {
        abort_if_feature_disabled: {
            const getIsFeatureEnabled = window["__oidc-spa_getIsFeatureEnabled"];

            if (getIsFeatureEnabled === undefined) {
                break abort_if_feature_disabled;
            }

            const isFeatureEnabled = getIsFeatureEnabled({
                feature: "proactive token renewal",
                issuerUri,
                clientId
            });

            if (!isFeatureEnabled) {
                log?.(
                    `Proactive token renewal (Session keep-alive) feature explicitly disabled for ${issuerUri} ${clientId}`
                );
                return;
            }
        }

        if (!currentTokens.hasRefreshToken && !canUseIframe) {
            log?.(
                [
                    "Session keep-alive disabled: no refresh token and no iframe support. ",
                    "Result: once tokens expire, continuing requires full reload."
                ].join(" ")
            );
            return;
        }

        const msBeforeExpiration_idleSessionLifetimeInSeconds =
            idleSessionLifetimeInSeconds === undefined ? undefined : idleSessionLifetimeInSeconds * 1000;

        const msBeforeExpiration_refreshToken =
            currentTokens.refreshTokenExpirationTime === undefined
                ? undefined
                : currentTokens.refreshTokenExpirationTime - currentTokens.getServerDateNow();
        const msBeforeExpiration_accessToken =
            currentTokens.accessTokenExpirationTime - currentTokens.getServerDateNow();

        let isRefreshTokenNeverExpiring = false;

        if (
            currentTokens.refreshTokenExpirationTime !== undefined &&
            currentTokens.refreshTokenExpirationTime >= INFINITY_TIME
        ) {
            const warningLines: string[] = [];

            if (scopes.includes("offline_access")) {
                warningLines.push("offline_access scope was explicitly requested.");
            } else if (isKeycloak({ issuerUri })) {
                warningLines.push("Keycloak likely enabled offline_access by default.");
            }

            if (warningLines.length > 0) {
                warningLines.push(
                    ...[
                        "Misconfiguration: offline_access is for native apps, not for web apps like yours. ",
                        "You lose SSO and users must log in after every reload."
                    ]
                );
                console.warn(`oidc-spa: ${warningLines.join(" ")}`);
                return;
            }

            isRefreshTokenNeverExpiring = true;
        }

        const RENEW_MS_BEFORE_EXPIRES = 30_000;
        const MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION = RENEW_MS_BEFORE_EXPIRES + 15_000;

        detect_session_reached_max_life: {
            if (msBeforeExpiration_refreshToken === undefined) {
                break detect_session_reached_max_life;
            }

            if (msBeforeExpiration_refreshToken > MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION) {
                break detect_session_reached_max_life;
            }

            console.warn(
                [
                    "oidc-spa: The session is nearing its maximum lifetime, and the user will soon need to log in again,",
                    `or you've configured a refresh_token with a TTL of ${toHumanReadableDuration(
                        msBeforeExpiration_refreshToken
                    )}.`,
                    `If it's the latter, the TTL is too short, it must be at least ${toHumanReadableDuration(
                        MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION
                    )} for reliable operation.`,
                    "Shorter lifetimes can cause unpredictable session expirations and are usually a misconfiguration.",
                    "\nIn either case, oidc-spa will not ping the auth server to keep the session alive."
                ].join(" ")
            );

            return;
        }

        let msBeforeExpiration = (() => {
            if (msBeforeExpiration_refreshToken !== undefined && !isRefreshTokenNeverExpiring) {
                log?.(
                    [
                        toHumanReadableDuration(msBeforeExpiration_refreshToken),
                        `before expiration of the refresh_token.`,
                        `Scheduling renewal of the tokens ${toHumanReadableDuration(
                            RENEW_MS_BEFORE_EXPIRES
                        )} before expiration as a way to keep the session alive on the OIDC server.`
                    ].join(" ")
                );

                return msBeforeExpiration_refreshToken;
            }

            if (msBeforeExpiration_idleSessionLifetimeInSeconds !== undefined) {
                if (
                    msBeforeExpiration_idleSessionLifetimeInSeconds < MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION
                ) {
                    throw new Error(
                        [
                            `oidc-spa: The configured idleSessionLifetimeInSeconds (${toHumanReadableDuration(
                                msBeforeExpiration_idleSessionLifetimeInSeconds
                            )}) is too short.`,
                            `For reliability, it must be at least ${toHumanReadableDuration(
                                MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION
                            )}.`,
                            "Very short session idle lifetimes are usually a misconfiguration, even for ultra sensitive apps."
                        ].join(" ")
                    );
                }

                log?.(
                    [
                        `You've set idleSessionLifetimeInSeconds to ${toHumanReadableDuration(
                            msBeforeExpiration_idleSessionLifetimeInSeconds
                        )}.`,
                        `This means the user session will expire after ${toHumanReadableDuration(
                            msBeforeExpiration_idleSessionLifetimeInSeconds
                        )} of inactivity (assuming you're right).`,
                        `Scheduling token renewal ${toHumanReadableDuration(
                            RENEW_MS_BEFORE_EXPIRES
                        )} before expiration to keep the session active on the OIDC server.`
                    ].join(" ")
                );

                return msBeforeExpiration_idleSessionLifetimeInSeconds;
            }

            const msBeforeExpiration =
                msBeforeExpiration_accessToken > MIN_ACCEPTABLE_MS_BEFORE_EXPIRATION
                    ? msBeforeExpiration_accessToken
                    : 3_600_000;

            log?.(
                [
                    "The auth server's idle session timeout is unknown.",
                    isRefreshTokenNeverExpiring && "(The refresh token never expires)",
                    `Assuming a default idle session TTL of ${toHumanReadableDuration(
                        msBeforeExpiration
                    )}.`,
                    `Scheduling token renewal ${toHumanReadableDuration(
                        RENEW_MS_BEFORE_EXPIRES
                    )} before expiration to keep the session active on the OIDC server.`
                ]
                    .filter(line => typeof line === "string")
                    .join(" ")
            );

            return msBeforeExpiration;
        })();

        const timer = setTimeout(
            async () => {
                {
                    const { isOnline, prOnline } = getIsOnline();

                    if (!isOnline) {
                        const didCameBackOnlineInTime = await Promise.race([
                            new Promise<false>(resolve =>
                                setTimeout(() => resolve(false), RENEW_MS_BEFORE_EXPIRES - 1_000)
                            ),
                            prOnline.then(() => true)
                        ]);

                        if (!didCameBackOnlineInTime) {
                            log?.(
                                [
                                    "The session expired on the OIDC server.",
                                    "We couldn't keep it alive because the browser was offline.",
                                    "We are not redirecting to the login page to support PWAs with offline features.",
                                    "However, the next getTokens() call will trigger a redirect to the Auth server login page."
                                ].join(" ")
                            );
                            return;
                        }
                    }
                }

                log?.(
                    `Renewing the tokens now as otherwise the session will be terminated by the auth server in ${toHumanReadableDuration(
                        RENEW_MS_BEFORE_EXPIRES
                    )}`
                );

                await oidc_loggedIn.renewTokens();
            },
            Math.min(
                msBeforeExpiration - RENEW_MS_BEFORE_EXPIRES,
                // NOTE: We want to make sure we do not overflow the setTimeout
                // that must be a 32 bit unsigned integer.
                // This can happen if the tokenExpirationTime is more than 24.8 days in the future.
                Math.pow(2, 31) - 1
            )
        );

        const { unsubscribeFromTokensChange } = oidc_loggedIn.subscribeToTokensChange(() => {
            clearTimeout(timer);
            unsubscribeFromTokensChange();
            scheduleTokenRefreshToKeepSessionAlive();
        });
    })();

    auto_logout: {
        abort_if_feature_disabled: {
            const getIsFeatureEnabled = window["__oidc-spa_getIsFeatureEnabled"];

            if (getIsFeatureEnabled === undefined) {
                break abort_if_feature_disabled;
            }

            const isFeatureEnabled = getIsFeatureEnabled({
                feature: "auto logout",
                issuerUri,
                clientId
            });

            if (!isFeatureEnabled) {
                log?.(`Auto Logout feature explicitly disabled for ${issuerUri} ${clientId}`);
                break auto_logout;
            }
        }

        {
            const entry = globalContext.autoLogoutRoutineAlreadyRunningArr.find(
                o => o.issuerUri === issuerUri && o.clientId === clientId
            );

            if (entry !== undefined) {
                entry.subscribeToAutoLogoutCountdownTick(({ secondsLeft }) => {
                    Array.from(autoLogoutCountdownTickCallbacks).forEach(tickCallback =>
                        tickCallback({ secondsLeft })
                    );
                });
                break auto_logout;
            }
        }

        const getCurrentRefreshTokenTtlInSeconds = () => {
            if (currentTokens.refreshTokenExpirationTime === undefined) {
                return idleSessionLifetimeInSeconds;
            }

            if (currentTokens.refreshTokenExpirationTime >= INFINITY_TIME) {
                return idleSessionLifetimeInSeconds ?? 0;
            }

            const ttlInSeconds =
                (currentTokens.refreshTokenExpirationTime - currentTokens.issuedAtTime) / 1000;

            if (idleSessionLifetimeInSeconds !== undefined) {
                return Math.min(idleSessionLifetimeInSeconds, ttlInSeconds);
            }

            return ttlInSeconds;
        };

        if (getCurrentRefreshTokenTtlInSeconds() === 0) {
            log?.("The refresh_token never expires, disabling auto logout mechanism.");
            break auto_logout;
        }

        if (getCurrentRefreshTokenTtlInSeconds() === undefined) {
            log?.(
                `${
                    currentTokens.hasRefreshToken
                        ? "The refresh token is opaque, we can't read it's expiration time"
                        : "No refresh token"
                }, and idleSessionLifetimeInSeconds was not set, can't implement auto logout mechanism.`
            );
            break auto_logout;
        }

        globalContext.autoLogoutRoutineAlreadyRunningArr.push({
            issuerUri,
            clientId,
            subscribeToAutoLogoutCountdownTick: next => {
                autoLogoutCountdownTickCallbacks.add(next);
            }
        });

        const { startCountdown } = createStartCountdown({
            tickCallback: async ({ secondsLeft }) => {
                const invokeAllCallbacks = (params: { secondsLeft: number | undefined }) => {
                    const { secondsLeft } = params;
                    Array.from(autoLogoutCountdownTickCallbacks).forEach(tickCallback =>
                        tickCallback({ secondsLeft })
                    );
                };

                if (secondsLeft === 0) {
                    cancel_if_offline: {
                        const { isOnline, prOnline } = getIsOnline();

                        if (isOnline) {
                            break cancel_if_offline;
                        }

                        const didCameBackOnline = await Promise.race([
                            new Promise<false>(resolve => setTimeout(() => resolve(false), 10_000)),
                            prOnline.then(() => true)
                        ]);

                        if (didCameBackOnline) {
                            break cancel_if_offline;
                        }

                        log?.(
                            [
                                "Normally now we should auto logout.",
                                "However since the browser is currently offline",
                                "we avoid calling logout() now to play nice in case",
                                "this app is a PWA.",
                                "Next getTokens() is called logout will be called"
                            ].join(" ")
                        );

                        unsubscribeFromIsUserActive();

                        invokeAllCallbacks({ secondsLeft: undefined });

                        wouldHaveAutoLoggedOutIfBrowserWasOnline = true;

                        return;
                    }

                    await callLogoutWithConfiguredAutoLogoutReturnToUrl();
                }

                invokeAllCallbacks({ secondsLeft });
            }
        });

        let stopCountdown: (() => void) | undefined = undefined;

        const evtIsUserActive = createEvtIsUserActive({
            configId,
            sessionId
        });

        const { unsubscribe: unsubscribeFromIsUserActive } = evtIsUserActive.subscribe(eventData => {
            if (eventData.isUserActive) {
                if (stopCountdown !== undefined) {
                    stopCountdown();
                    stopCountdown = undefined;
                }
            } else {
                assert(stopCountdown === undefined, "902992");

                const currentRefreshTokenTtlInSeconds = getCurrentRefreshTokenTtlInSeconds();

                assert(currentRefreshTokenTtlInSeconds !== undefined, "902992326");

                stopCountdown = startCountdown({
                    countDownFromSeconds: Math.floor(
                        (currentRefreshTokenTtlInSeconds * 1_000 -
                            eventData.hasBeenInactiveForHowLongMs) /
                            1_000
                    )
                }).stopCountdown;
            }
        });

        {
            const currentRefreshTokenTtlInSeconds = getCurrentRefreshTokenTtlInSeconds();

            assert(currentRefreshTokenTtlInSeconds !== undefined, "9029923253");

            log?.(
                [
                    `The user will be automatically logged out after ${toHumanReadableDuration(
                        currentRefreshTokenTtlInSeconds * 1_000
                    )} of inactivity.`,
                    idleSessionLifetimeInSeconds === undefined
                        ? undefined
                        : `It was artificially defined by using the idleSessionLifetimeInSeconds param.`
                ]
                    .filter(x => x !== undefined)
                    .join("\n")
            );
        }
    }

    return oidc_loggedIn;
}
