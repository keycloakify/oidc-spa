import type { Signal, EnvironmentProviders } from "@angular/core";
import type { HttpInterceptorFn, HttpRequest } from "@angular/common/http";
import type { CanActivateFn } from "@angular/router";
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
import type { MaybeAsync } from "../tools/MaybeAsync";
import type { OptionallyAsyncGetterOrDirectValue } from "../tools/GetterOrDirectValue";
import { assert, type Equals } from "../tools/tsafe/assert";

export type { IdTokenClaims, OidcProviderMetadata, OidcUserInfo, OidcTokens, Oidc, AutoLogoutState };

export type InjectOidc<User> = {
    (params?: { assert?: undefined }): Oidc_angular<User>;
    (params: { assert: "user logged in" }): Oidc_angular.LoggedIn<User>;
    (params: { assert: "user not logged in" }): Oidc_angular.NotLoggedIn;
};

export type Oidc_angular<User> =
    | (Oidc_angular.NotReady & {
          isUserLoggedIn?: never;
          issuerUri?: never;
          clientId?: never;
          validRedirectUri?: never;

          logout?: never;
          renewTokens?: never;
          getTokens?: never;
          getAccessToken?: never;
          startAuthorization?: never;
          authorizationResult?: never;
          isNewBrowserSession?: never;

          login?: never;
          user?: never;
          refreshUser?: never;
      })
    | (Oidc_angular.NotLoggedIn & {
          logout?: never;
          renewTokens?: never;
          getTokens?: never;
          getAccessToken?: never;
          startAuthorization?: never;
          authorizationResult?: never;
          isNewBrowserSession?: never;
          user?: never;
          refreshUser?: never;
      })
    | (Oidc_angular.LoggedIn<User> & {
          login?: never;
          initializationError?: never;
      });

export namespace Oidc_angular {
    export type NotReady = {
        isOidcReady: false;
        initializationError: OidcInitializationError | undefined;
    };

    export type NotLoggedIn = {
        isOidcReady: true;
        isUserLoggedIn: false;
        issuerUri: string;
        clientId: string;
        validRedirectUri: string;
        login: (params?: {
            returnToUrl?: string;
            authorizationParams?: Record<string, string | string[] | undefined>;
            transformAuthorizationUrl?: (params: { authorizationUrl: string }) => string;
        }) => Promise<never>;
        initializationError: OidcInitializationError | undefined;
    };

    export type LoggedIn<User> = {
        isOidcReady: true;
        isUserLoggedIn: true;
        issuerUri: string;
        clientId: string;
        validRedirectUri: string;
        logout: Oidc.LoggedIn["logout"];
        renewTokens: Oidc.LoggedIn["renewTokens"];
        getTokens: Oidc.LoggedIn["getTokens"];
        getAccessToken: Oidc.LoggedIn["getAccessToken"];
        startAuthorization: Oidc.LoggedIn["startAuthorization"];
        authorizationResult: Oidc.LoggedIn["authorizationResult"];
        isNewBrowserSession: boolean;
        user: Signal<User>;
        refreshUser: () => Promise<void>;
    };
}

export type GetOidc<User> = {
    (params?: { assert?: undefined }): Promise<Oidc<User>>;
    (params: { assert: "user logged in" }): Promise<Oidc.LoggedIn<User>>;
    (params: { assert: "user not logged in" }): Promise<Oidc.NotLoggedIn>;
};

export type RuntimeConfigs = RuntimeConfigs.Real | RuntimeConfigs.Mock;

export namespace RuntimeConfigs {
    export type Real = {
        mode: "real";
        issuerUri: string;
        debugLogs?: boolean;
        clientId: string;
        idleSessionLifetimeInSeconds?: number;
        scopes?: string[];
        transformAuthorizationUrl?: (params: {
            authorizationUrl: string;
            isNonInteractive: boolean;
        }) => string;
        authorizationParams?:
            | Record<string, string | string[] | undefined>
            | ((params: { isNonInteractive: boolean }) => Record<string, string | string[] | undefined>);
        tokenParams?: Record<string, string | string[] | undefined>;
        sessionRestorationMethod?: "iframe" | "foreground redirect" | "auto";
        __oidcProviderMetadata?: OidcProviderMetadata;
        disableDPoP?: true;
    };

    assert<Equals<Omit<Real, "mode">, Omit<ParamsOfCreateOidc<unknown>, "createUser">>>;

    export type Mock = {
        mode: "mock";
        issuerUri_mock?: string;
        accessToken_mock?: string;
        clientId_mock?: string;
        idTokenClaims_mock?: IdTokenClaims;
        refreshToken_mock?: string;
        idToken_mock?: string;
        isUserInitiallyLoggedIn?: boolean;
    };
}

export type OidcSpaUtils<User> = {
    provideOidc: (
        getRuntimeConfigsOrRuntimeConfigs: OptionallyAsyncGetterOrDirectValue<void, RuntimeConfigs>
    ) => EnvironmentProviders;
    /** Read isOidcReady before accessing ready-only properties; this state can be read during SSR. */
    injectOidc: InjectOidc<User>;
    /** Inject once in the component that displays the inactivity warning. */
    injectAutoLogout: (params?: {
        warnUserSecondsBeforeAutoLogout?: number;
        returnToUrl?: string | (() => string);
    }) => Signal<AutoLogoutState>;
    getOidc: GetOidc<User>;
    createOidcInterceptor: (params: {
        /**
         * May inject services. Return false before reading auth state for requests that load
         * runtime configuration. Pending auth reads are retried once core is ready.
         * Requests made by createUser must not depend on the user being constructed.
         * If a token is unavailable, forwards the original request and leaves its response to HttpClient.
         */
        shouldInjectAccessToken: (req: HttpRequest<unknown>) => boolean;
    }) => HttpInterceptorFn;
    /**
     * Use `canActivate: [enforceLoginGuard]` or `canActivateChild: [enforceLoginGuard]`.
     * Protected routes must use `RenderMode.Client` in app.routes.server.ts.
     *
     * Resolves once the user is ready. Redirecting to the identity provider leaves the promise pending.
     */
    enforceLoginGuard: (
        route: Parameters<CanActivateFn>[0],
        state: Parameters<CanActivateFn>[1]
    ) => Promise<true>;
};

assert<
    Equals<
        NonNullable<Parameters<OidcSpaUtils<unknown>["injectAutoLogout"]>[0]>,
        Parameters<Oidc.LoggedIn["setAutoLogoutParams"]>[0]
    >
>;

export type CreateClientUser<User> = (params: {
    isMock: boolean;
    idTokenClaims: IdTokenClaims;
    accessToken: string;
    fetchUserInfo: () => Promise<OidcUserInfo>;
    issuerUri: string;
    clientId: string;
    validRedirectUri: string;
    user_current: User | undefined;
}) => MaybeAsync<User>;
