import type {
    OidcInitializationError,
    ParamsOfCreateOidc,
    IdTokenClaims,
    OidcProviderMetadata,
    OidcUserInfo,
    Oidc,
    OidcTokens,
    AutoLogoutState
} from "../core";
import type { Accessor } from "solid-js";
import type { FunctionMiddlewareAfterServer, RequestMiddlewareAfterServer } from "@tanstack/solid-start";
import type { MaybeAsync } from "../tools/MaybeAsync";
import { assert, type Equals } from "../tools/tsafe/assert";
import type { AccessTokenClaims_specs as AccessTokenClaims } from "../server";

export type { IdTokenClaims, OidcProviderMetadata, OidcUserInfo, OidcTokens, Oidc, AutoLogoutState };
export type { AccessTokenClaims };

/**
 * Auth state to branch on. Safe to call in any component, on the server and in the browser.
 *
 * Every field is an accessor, so the result can be destructured.
 *
 * This is the only reactive view of the auth state. To use the session (`user`, `login`,
 * `logout`...), render a child component once the state is known and call `useOidc` in it:
 *
 * ```tsx
 * const { isUserLoggedIn } = useOidcState();
 *
 * <Show when={isUserLoggedIn()}>
 *     <ComponentThatCallsUseOidcAssertingUserLoggedIn />
 * </Show>
 * ```
 */
export type UseOidcState = () => OidcState_solid;

export type OidcState_solid = {
    /**
     * `false` until the auth state of the user is established, then `true`.
     *
     * Always `false` on the server and during hydration.
     * Stays `false` forever if the initialization failed before the state could be established,
     * `initializationError()` is defined in that case.
     */
    isOidcReady: Accessor<boolean>;
    /**
     * `undefined` while `isOidcReady()` is `false`: we do not know yet.
     * Then `true` or `false`.
     *
     * - `isUserLoggedIn()`: the user is known to be logged in.
     * - `isUserLoggedIn() === false`: the user is known not to be logged in.
     *
     * Does not change once defined: logging in and logging out reload the app.
     */
    isUserLoggedIn: Accessor<boolean | undefined>;
    /**
     * Defined if the initialization failed, `undefined` otherwise (including while not ready).
     *
     * When defined, either `isOidcReady()` stays `false`, or the app runs with the
     * user not logged in (`isUserLoggedIn() === false`).
     */
    initializationError: Accessor<OidcInitializationError | undefined>;
};

/**
 * Access to the session. The assertion is mandatory.
 *
 * Call it in a component that is only rendered when the assertion holds, typically
 * under a route protected by `enforceLogin` or under a `<Show>` on `useOidcState()`.
 *
 * Throws if the assertion is wrong when the component is created. This is always the
 * case on the server and whenever `isOidcReady()` is still `false`.
 *
 * What is returned is a plain object of plain values, it can be destructured.
 * The only thing that can change while the component is mounted is `user`, which is an accessor.
 */
export type UseOidc<User_client> = {
    (params: { assert: "user logged in" }): Oidc_solid.LoggedIn<User_client>;
    (params: { assert: "user not logged in" }): Oidc_solid.NotLoggedIn;
};

export namespace Oidc_solid {
    export type NotLoggedIn = {
        issuerUri: string;
        clientId: string;
        validRedirectUri: string;
        login: (params?: {
            returnToUrl?: string;
            authorizationParams?: Record<string, string | string[] | undefined>;
            transformAuthorizationUrl?: (params: { authorizationUrl: string }) => string;
        }) => Promise<never>;
    };

    export type LoggedIn<User_client> = {
        issuerUri: string;
        clientId: string;
        validRedirectUri: string;
        logout: Oidc.LoggedIn["logout"];
        renewTokens: Oidc.LoggedIn["renewTokens"];
        startAuthorization: Oidc.LoggedIn["startAuthorization"];
        authorizationResult: Oidc.LoggedIn["authorizationResult"];
        isNewBrowserSession: boolean;
        /**
         * Always defined. Updates when the user changes, for example after `refreshUser()`.
         */
        user: Accessor<User_client>;
        refreshUser: () => Promise<void>;
    };
}

/**
 * Mount once, in the component that displays the inactivity warning.
 *
 * Both fields are accessors, so the result can be destructured.
 * The params are read once, when the component is created.
 *
 * ```tsx
 * const { shouldDisplayWarning, secondsLeftBeforeAutoLogout } = useAutoLogout();
 *
 * <Show when={shouldDisplayWarning()}>
 *     <p>You will be logged out in {secondsLeftBeforeAutoLogout()} seconds.</p>
 * </Show>
 * ```
 */
export type UseAutoLogout = (params?: {
    warnUserSecondsBeforeAutoLogout?: number;
    returnToUrl?: string | (() => string);
}) => AutoLogout_solid;

export type AutoLogout_solid = {
    /**
     * `true` during the countdown that precedes the auto logout, `false` the rest of the time.
     *
     * Always `false` on the server, while OIDC is not ready and when the user is not logged in.
     */
    shouldDisplayWarning: Accessor<boolean>;
    /**
     * Seconds left before the user is logged out.
     *
     * Only meaningful during the countdown: throws if read while `shouldDisplayWarning()` is `false`.
     * Read it under `<Show when={shouldDisplayWarning()}>`.
     */
    secondsLeftBeforeAutoLogout: Accessor<number>;
};

export type GetOidc<User_client> = {
    (params?: { assert?: undefined }): Promise<Oidc<User_client>>;
    (params: { assert: "user logged in" }): Promise<Oidc.LoggedIn<User_client>>;
    (params: { assert: "user not logged in" }): Promise<Oidc.NotLoggedIn>;
};

export type OidcFnMiddleware<User_server> = {
    (params?: {
        require?: undefined;
        hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
    }): OidcFnMiddleware.TanStackFnMiddleware<{
        oidc: Oidc_server<User_server>;
    }>;
    (params?: {
        require?: "authed request";
        hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
    }): OidcFnMiddleware.TanStackFnMiddleware<{
        oidc: Oidc_server.LoggedIn<User_server>;
    }>;
};

export namespace OidcFnMiddleware {
    export type TanStackFnMiddleware<T> = FunctionMiddlewareAfterServer<
        {},
        unknown,
        undefined,
        T,
        {},
        undefined,
        undefined
    >;
}

export type Oidc_server<User_server> =
    | Oidc_server.LoggedIn<User_server>
    | (Oidc_server.NotLoggedIn & {
          user?: never;
          accessToken?: never;
      });

export namespace Oidc_server {
    export type NotLoggedIn = {
        isAuthedRequest: false;
    };

    export type LoggedIn<User_server> = {
        isAuthedRequest: true;
        user: User_server;
        accessToken: string;
    };
}

export type OidcRequestMiddleware<User_server> = {
    (params?: {
        require?: undefined;
        hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
    }): OidcRequestMiddleware.TanstackRequestMiddleware<{
        oidc: Oidc_server<User_server>;
    }>;
    (params?: {
        require?: "authed request";
        hasAuthorization?: (params: { user: User_server }) => MaybeAsync<boolean>;
    }): OidcRequestMiddleware.TanstackRequestMiddleware<{
        oidc: Oidc_server.LoggedIn<User_server>;
    }>;
};

export namespace OidcRequestMiddleware {
    export type TanstackRequestMiddleware<T> = RequestMiddlewareAfterServer<{}, undefined, T>;
}

export type RuntimeConfigs<User_server> =
    | RuntimeConfigs.Real<User_server extends undefined ? false : true>
    | RuntimeConfigs.Mock<User_server extends undefined ? false : true>;

export namespace RuntimeConfigs {
    export type Real<HasServer> = {
        mode: "real";
        issuerUri: string;
        debugLogs?: boolean;
        client: {
            clientId: string;
            idleSessionLifetimeInSeconds?: number;
            scopes?: string[];
            transformAuthorizationUrl?: (params: {
                authorizationUrl: string;
                isNonInteractive: boolean;
            }) => string;
            authorizationParams?:
                | Record<string, string | string[] | undefined>
                | ((params: {
                      isNonInteractive: boolean;
                  }) => Record<string, string | string[] | undefined>);
            tokenParams?: Record<string, string | string[] | undefined>;
            sessionRestorationMethod?: "iframe" | "foreground redirect" | "auto";
            __oidcProviderMetadata?: OidcProviderMetadata;
            disableDPoP?: true;
        };
    } & (HasServer extends true
        ? {
              server:
                  | {
                        accessTokenValidationMethod: "offline JWT validation";
                        expectedAccessTokenAudience: string;
                    }
                  | {
                        accessTokenValidationMethod: "introspection endpoint";
                        clientId: string;
                        clientSecret: string;
                    };
          }
        : {});

    assert<
        Equals<
            Real<false>["client"] & Pick<Real<false>, "issuerUri" | "debugLogs">,
            Omit<ParamsOfCreateOidc<unknown>, "createUser">
        >
    >;

    export type Mock<HasServer> = {
        mode: "mock";
        issuerUri_mock?: string;
        accessToken_mock?: string;
        client?: {
            clientId_mock?: string;
            idTokenClaims_mock?: IdTokenClaims;
            refreshToken_mock?: string;
            idToken_mock?: string;
            isUserInitiallyLoggedIn?: boolean;
        };
    } & (HasServer extends true
        ? {
              server?: {
                  accessTokenClaims_mock?: AccessTokenClaims;
              };
          }
        : {});
}

export type OidcSpaUtils<User_client, User_server> = {
    useOidcState: UseOidcState;
    useOidc: UseOidc<User_client>;
    useAutoLogout: UseAutoLogout;
    getOidc: GetOidc<User_client>;
    /**
     * Use `beforeLoad: enforceLogin` with `ssr: false` on a protected route or layout.
     * Skips preloading of protected routes, even when the user is logged in.
     *
     * Resolves once the user is ready. Redirecting to the identity provider leaves the promise pending.
     */
    enforceLogin: (
        beforeLoadContextOptions: TanStackRouterBeforeLoadContextOptionsLike
    ) => Promise<void | never>;
} & (User_server extends undefined
    ? {}
    : {
          oidcFnMiddleware: OidcFnMiddleware<User_server>;
          oidcRequestMiddleware: OidcRequestMiddleware<User_server>;
      });

assert<
    Equals<
        NonNullable<Parameters<OidcSpaUtils<unknown, unknown>["useAutoLogout"]>[0]>,
        Parameters<Oidc.LoggedIn["setAutoLogoutParams"]>[0]
    >
>;

export type TanStackRouterBeforeLoadContextOptionsLike = {
    cause: "preload" | string;
    abortController: AbortController;
};

export type CreateClientUser<User_client> = (params: {
    isMock: boolean;
    idTokenClaims: IdTokenClaims;
    accessToken: string;
    fetchUserInfo: () => Promise<OidcUserInfo>;
    issuerUri: string;
    clientId: string;
    validRedirectUri: string;
    user_current: User_client | undefined;
}) => MaybeAsync<User_client>;

export type CreateServerUser<User_server> = (params: {
    isMock: boolean;
    accessTokenClaims: AccessTokenClaims;
    accessToken: string;
}) => MaybeAsync<User_server>;
