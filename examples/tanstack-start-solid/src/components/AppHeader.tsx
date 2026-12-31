import { Show, Switch, Match } from "solid-js";
import { Link } from "@tanstack/solid-router";
import { createKeycloakUtils, isKeycloak } from "oidc-spa/keycloak-utils";
import { useOidcState, useOidc } from "#/oidc";

export function AppHeader() {
    const { isUserLoggedIn } = useOidcState();

    return (
        <header class="app-header">
            <div class="header-inner">
                <Link to="/" class="brand">
                    My App
                </Link>
                <nav aria-label="Main navigation">
                    <Link to="/" activeOptions={{ exact: true }}>
                        Home
                    </Link>
                    <Link to="/todo-list-server-function">Todos · Server function</Link>
                    <Link to="/todo-list-api">Todos · API</Link>
                    <Show when={isUserLoggedIn()}>
                        <AdminLink />
                    </Show>
                </nav>
                <div class="actions">
                    <AuthButtons />
                </div>
            </div>
        </header>
    );
}

function AdminLink() {
    const { user } = useOidc({ assert: "user logged in" });

    return (
        <Show when={user().canSeeAdminNavigation}>
            <Link to="/todo-list-admin">Admin</Link>
        </Show>
    );
}

function AuthButtons() {
    const { isOidcReady, isUserLoggedIn } = useOidcState();

    return (
        <Switch>
            <Match when={!isOidcReady()}>{null}</Match>
            <Match when={isUserLoggedIn()}>
                <AuthButtonsLoggedIn />
            </Match>
            <Match when={!isUserLoggedIn()}>
                <AuthButtonsNotLoggedIn />
            </Match>
        </Switch>
    );
}

function AuthButtonsLoggedIn() {
    const { user, logout } = useOidc({ assert: "user logged in" });

    return (
        <>
            <Link to="/account" class="avatar" aria-label="Open your account">
                <img
                    src={user().avatarImgUrl}
                    alt={`${user().displayName}'s avatar`}
                    width={32}
                    height={32}
                />
            </Link>
            <button type="button" onClick={() => logout()}>
                Logout
            </button>
        </>
    );
}

function AuthButtonsNotLoggedIn() {
    const { login, issuerUri } = useOidc({ assert: "user not logged in" });

    const keycloakUtils = isKeycloak({ issuerUri }) ? createKeycloakUtils({ issuerUri }) : undefined;

    return (
        <>
            <button type="button" class="button-primary" onClick={() => login({})}>
                Login
            </button>
            {keycloakUtils !== undefined && (
                <button
                    type="button"
                    onClick={() =>
                        login({
                            transformAuthorizationUrl: keycloakUtils.transformAuthorizationUrl_register
                        })
                    }
                >
                    Register
                </button>
            )}
        </>
    );
}
