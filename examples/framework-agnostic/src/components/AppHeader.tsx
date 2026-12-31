import { Link, NavLink } from "react-router";
import { createKeycloakUtils, isKeycloak } from "oidc-spa/keycloak-utils";
import { assert } from "tsafe";
import { getOidcSync, useUser } from "~/oidc";

export function AppHeader() {
    const { isUserLoggedIn } = getOidcSync();

    return (
        <header className="app-header">
            <div className="header-inner">
                <Link to="/" className="brand">
                    My App
                </Link>
                <nav aria-label="Main navigation">
                    <NavLink to="/" end>
                        Home
                    </NavLink>
                    <NavLink to="/todo-list">Todos</NavLink>
                </nav>
                <div className="actions">
                    {isUserLoggedIn ? <AuthButtonsLoggedIn /> : <AuthButtonsNotLoggedIn />}
                </div>
            </div>
        </header>
    );
}

function AuthButtonsLoggedIn() {
    const oidc = getOidcSync();
    assert(oidc.isUserLoggedIn);

    const user = useUser();
    const { logout } = oidc;

    return (
        <>
            <Link to="/account" className="avatar" aria-label="Open your account">
                {/* The avatar URL comes from the configured identity provider. */}
                <img
                    src={user.avatarImgUrl}
                    alt={`${user.displayName}'s avatar`}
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
    const oidc = getOidcSync();
    assert(!oidc.isUserLoggedIn);

    const { login, issuerUri, initializationError } = oidc;

    const keycloakUtils = isKeycloak({ issuerUri }) ? createKeycloakUtils({ issuerUri }) : undefined;

    return (
        <>
            <button
                type="button"
                className="button-primary"
                disabled={initializationError !== undefined}
                onClick={() => login({ doesCurrentHrefEnforceLogin: false })}
            >
                Login
            </button>
            {keycloakUtils !== undefined && (
                <button
                    type="button"
                    disabled={initializationError !== undefined}
                    onClick={() =>
                        login({
                            doesCurrentHrefEnforceLogin: false,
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
