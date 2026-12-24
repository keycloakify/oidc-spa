import { Link, NavLink } from "react-router";
import { keycloak } from "~/keycloak";
import userPictureFallback from "../assets/userPictureFallback.svg";

export function AppHeader() {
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
                    <AuthButtons />
                </div>
            </div>
        </header>
    );
}

function AuthButtons() {
    if (!keycloak.authenticated) {
        return (
            <>
                <button
                    type="button"
                    className="button-primary"
                    // oidc-spa specific. Back from Keycloak can return to this public page.
                    onClick={() => keycloak.login({ doesCurrentHrefEnforceLogin: false })}
                >
                    Login
                </button>
                <button type="button" onClick={() => keycloak.register()}>
                    Register
                </button>
            </>
        );
    }

    return (
        <>
            <Link to="/account" className="avatar" aria-label="Open your account">
                <img
                    src={keycloak.tokenParsed?.picture ?? userPictureFallback}
                    alt=""
                    width={32}
                    height={32}
                />
            </Link>
            <button type="button" onClick={() => keycloak.logout()}>
                Logout
            </button>
        </>
    );
}
