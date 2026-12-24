import type { ComponentProps } from "react";
import type { MiddlewareFunction } from "react-router";
import {
    oidcSpa,
    type AutoLogoutState,
    type OidcSpaUtils,
    type CreateClientUser,
    type OidcInitializationError,
    type Oidc,
    type Oidc_react,
    type UseOidc,
    type RuntimeConfigs
} from "../../src/react";
import { assert, type Equals } from "../../src/tools/tsafe/assert";

type User = { displayName: string };

// Never invoked: exercise inference, overloads and builder ordering as a consumer.
export async function checkTypes() {
    // @ts-expect-error creating utilities requires a user factory and runtime configs
    oidcSpa.createUtils();
    // @ts-expect-error runtime configs require a user factory first
    oidcSpa.withRuntimeConfigs({ mode: "mock" });

    const createUser: CreateClientUser<User> = async ({ idTokenClaims, user_current }) => {
        assert<Equals<typeof user_current, User | undefined>>;
        return { displayName: String(idTokenClaims.name) };
    };
    const builder = oidcSpa.withUser(createUser);
    // @ts-expect-error creating utilities requires runtime configs
    builder.createUtils();
    const configured = builder.withRuntimeConfigs({ mode: "mock", isUserInitiallyLoggedIn: false });
    const utils = configured.createUtils();
    assert<Equals<typeof utils, OidcSpaUtils<User>>>;
    assert<Equals<UseOidc<User>, UseOidc<User, false>>>;
    assert<Equals<OidcSpaUtils<User>, OidcSpaUtils<User, false>>>;
    assert<Equals<Oidc_react<User>, Oidc_react<User, false>>>;
    assert<Equals<Oidc_react.NotReady, Oidc_react.NotReady<false>>>;
    const state = utils.useOidc();
    assert<Equals<typeof state, Oidc_react<User>>>;
    // @ts-expect-error the countdown has its own hook
    state.autoLogoutState;
    const autoLogoutState = utils.useAutoLogout({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () => "/inactivity-logout"
    });
    assert<Equals<typeof autoLogoutState, AutoLogoutState>>;
    // @ts-expect-error the logout destination must resolve synchronously
    utils.useAutoLogout({ returnToUrl: async () => "/inactivity-logout" });
    if (!state.isOidcReady) {
        assert<Equals<typeof state.isUserLoggedIn, undefined>>;
        assert<Equals<typeof state.initializationError, OidcInitializationError | undefined>>;
        // @ts-expect-error Suspense requires an explicit client-only opt-in
        state.suspensePromise;
    }
    const loggedIn = utils.useOidc({ assert: "user logged in" });
    assert<Equals<typeof loggedIn.user, User>>;
    const loggedOut = utils.useOidc({ assert: "user not logged in" });
    assert<Equals<typeof loggedOut, Oidc_react.NotLoggedIn>>;
    loggedOut.login();
    // @ts-expect-error route-enforcement options belong to the imperative API
    loggedOut.login({ doesCurrentHrefEnforceLogin: true });
    const oidc = await utils.getOidc();
    assert<Equals<typeof oidc, Oidc<User>>>;
    if (oidc.isUserLoggedIn) {
        const user = await oidc.getUser();
        assert<Equals<typeof user, User>>;
    }

    utils.enforceLogin satisfies MiddlewareFunction;
    await utils.enforceLogin({
        cause: "enter",
        abortController: new AbortController()
    });
    const url = new URL("https://app.test/private#security");
    const request = { signal: new AbortController().signal };
    await utils.enforceLogin({ request, url }, async () => {});
    // @ts-expect-error React Router must supply the full destination URL
    await utils.enforceLogin({ request }, async () => {});
    // @ts-expect-error React Router always supplies a cancellation signal
    await utils.enforceLogin({ request: {}, url }, async () => {});
    const Guarded = utils.withLoginEnforced({
        component: (props: { greeting: string }) => props.greeting,
        errorComponent: ({ oidcInitializationError }) => {
            assert<Equals<typeof oidcInitializationError, OidcInitializationError>>;
            return oidcInitializationError.message;
        }
    });
    assert<Equals<ComponentProps<typeof Guarded>, { greeting: string }>>;
    // @ts-expect-error guarded components retain their required props
    Guarded({});
    // @ts-expect-error withUser can only be called once
    builder.withUser(createUser);
    // @ts-expect-error the user factory must match the explicit user type
    oidcSpa.withUser<User>(() => ({ displayName: 123 }));
    // @ts-expect-error runtime configs use mode rather than implementation
    builder.withRuntimeConfigs({ implementation: "mock" });

    const explicit = oidcSpa
        .withUser<User>(createUser)
        .withRuntimeConfigs(() => ({ mode: "mock" }))
        .createUtils();
    assert<Equals<typeof explicit, typeof utils>>;
    const inferred = oidcSpa
        .withUser(async () => ({ displayName: "Alice" }))
        .withRuntimeConfigs(async (): Promise<RuntimeConfigs> => ({ mode: "mock" }))
        .createUtils();
    assert<Equals<typeof inferred, typeof utils>>;

    const clientOnlyBuilder = oidcSpa.withClientOnly();
    // @ts-expect-error the client-only opt-in can only be called once
    clientOnlyBuilder.withClientOnly();
    // @ts-expect-error client-only mode still requires a user factory and runtime configs
    clientOnlyBuilder.createUtils();
    const clientOnly = clientOnlyBuilder
        .withUser(createUser)
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    assert<Equals<typeof clientOnly, OidcSpaUtils<User, true>>>;
    const clientState = clientOnly.useOidc();
    assert<Equals<typeof clientState, Oidc_react<User, true>>>;
    if (!clientState.isOidcReady) {
        assert<Equals<typeof clientState.suspensePromise, Promise<void | never>>>;
    }
    const clientOnlyAfterUser = builder
        .withClientOnly()
        .withRuntimeConfigs({ mode: "mock" })
        .createUtils();
    assert<Equals<typeof clientOnlyAfterUser, typeof clientOnly>>;
    const clientOnlyAfterConfigs = configured.withClientOnly().createUtils();
    assert<Equals<typeof clientOnlyAfterConfigs, typeof clientOnly>>;
    // Opting in returns a new builder and leaves the original hydration-safe.
    assert<Equals<ReturnType<typeof configured.createUtils>, OidcSpaUtils<User>>>;

    // @ts-expect-error auto-login mode has been removed
    configured.withAutoLogin();
    // @ts-expect-error initialization is exposed through useOidc
    utils.OidcInitializationGate;
    // @ts-expect-error page protection takes an options object
    utils.withLoginEnforced((props: { greeting: string }) => props.greeting);
}
