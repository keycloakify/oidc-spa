import type { ReactNode, ComponentType } from "react";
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
import { assert, type Equals } from "../tools/tsafe/assert";

export type { IdTokenClaims, OidcProviderMetadata, OidcUserInfo, OidcTokens, Oidc, AutoLogoutState };

export type UseOidc<User, IsClientOnly extends boolean = false> = {
    (params?: { assert?: undefined }): Oidc_react<User, IsClientOnly>;
    (params: { assert: "user logged in" }): Oidc_react.LoggedIn<User>;
    (params: { assert: "user not logged in" }): Oidc_react.NotLoggedIn;
};

export type Oidc_react<User, IsClientOnly extends boolean = false> =
    | (Oidc_react.NotReady<IsClientOnly> & {
          isUserLoggedIn?: never;
          issuerUri?: never;
          clientId?: never;
          validRedirectUri?: never;

          logout?: never;
          renewTokens?: never;
          startAuthorization?: never;
          authorizationResult?: never;
          isNewBrowserSession?: never;

          login?: never;
          user?: never;
          refreshUser?: never;
      })
    | (Oidc_react.NotLoggedIn & {
          logout?: never;
          renewTokens?: never;
          startAuthorization?: never;
          authorizationResult?: never;
          isNewBrowserSession?: never;
          user?: never;
          refreshUser?: never;
          suspensePromise?: never;
      })
    | (Oidc_react.LoggedIn<User> & {
          login?: never;
          initializationError?: never;
          suspensePromise?: never;
      });

export namespace Oidc_react {
    export type NotReady<IsClientOnly extends boolean = false> = {
        isOidcReady: false;
        initializationError: OidcInitializationError | undefined;
    } & (IsClientOnly extends true
        ? {
              suspensePromise: Promise<void | never>;
          }
        : {});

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
        startAuthorization: Oidc.LoggedIn["startAuthorization"];
        authorizationResult: Oidc.LoggedIn["authorizationResult"];
        isNewBrowserSession: boolean;
        user: User;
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

export type OidcSpaUtils<User, IsClientOnly extends boolean = false> = {
    useOidc: UseOidc<User, IsClientOnly>;
    /** Mount once in the component that displays the inactivity warning. */
    useAutoLogout: (params?: {
        warnUserSecondsBeforeAutoLogout?: number;
        returnToUrl?: string | (() => string);
    }) => AutoLogoutState;
    getOidc: GetOidc<User>;
    /**
     * Protects routes in React Router 7.15+ (Framework or Data Mode) and TanStack Router/Start.
     * For other routers or React Router Declarative Mode, use the `withLoginEnforced` HOC.
     *
     * Use `export const clientMiddleware = [enforceLogin]` in React Router Framework Mode,
     * `middleware: [enforceLogin]` in Data Mode, or `beforeLoad: enforceLogin` in TanStack Router.
     *
     * If you write your own React Router middleware, call `await enforceLogin(args, next)`.
     * This keeps the destination available to authorization requests in loaders and actions.
     *
     * Resolves once the user is ready and any downstream middleware has completed.
     * Redirecting to the identity provider leaves the promise pending.
     */
    enforceLogin: {
        (beforeLoadContextOptions: TanStackRouterBeforeLoadContextOptionsLike): Promise<void | never>;
        (
            clientDataFunctionArgs: ReactRouterClientDataFunctionArgsLike,
            next: () => Promise<unknown>
        ): Promise<void | never>;
    };
    withLoginEnforced: <Props extends Record<string, unknown>>(params: {
        component: ComponentType<Props>;
        errorComponent?: ComponentType<{ oidcInitializationError: OidcInitializationError }>;
        pendingComponent?: ComponentType;
    }) => (props: Props) => ReactNode;
};

assert<
    Equals<
        NonNullable<Parameters<OidcSpaUtils<unknown, boolean>["useAutoLogout"]>[0]>,
        Parameters<Oidc.LoggedIn["setAutoLogoutParams"]>[0]
    >
>;

export type TanStackRouterBeforeLoadContextOptionsLike = {
    cause: "preload" | string;
    abortController: AbortController;
};

export type ReactRouterClientDataFunctionArgsLike = {
    request: Pick<Request, "signal">;
    url: URL;
    unstable_initiator?: string;
    initiator?: string;
};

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
