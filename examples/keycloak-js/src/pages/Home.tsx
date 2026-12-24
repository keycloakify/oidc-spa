import { Link } from "react-router";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/v11_overhaul/examples/keycloak-js";

export default function Home() {
    return (
        <article className="home-guide">
            <h1>Migrating from keycloak-js</h1>
            <p>
                Already using Keycloak in a React app? Keep your route guards and API calls. Install{" "}
                <code>oidc-spa</code> and change the import in{" "}
                <a href={`${sourceUrl}/src/keycloak.ts`}>src/keycloak.ts</a>.
            </p>
            <pre>
                <code>{`- import Keycloak from "keycloak-js";
+ import { Keycloak } from "oidc-spa/keycloak-js";`}</code>
            </pre>
            <p>
                Register the <a href={`${sourceUrl}/vite.config.ts`}>Vite plugin</a> so the browser
                protections run before your application code. This app still calls{" "}
                <code>keycloak.init()</code> once before mounting React Router.
            </p>
            <div className="example-links">
                <Link to="/todo-list">
                    <strong>Todos</strong>
                    <span>Sign in and add a todo through the protected Express API.</span>
                </Link>
                <Link to="/account">
                    <strong>Account</strong>
                    <span>See the profile read from keycloak.tokenParsed.</span>
                </Link>
            </div>
            <section aria-labelledby="migration-heading">
                <h2 id="migration-heading">What changes under the hood?</h2>
                <ol>
                    <li>
                        <h3>Protect the browser and the token</h3>
                        <p>
                            Browser runtime freeze protects sensitive browser APIs against tampering.
                            With token substitution, your code sees a placeholder in{" "}
                            <code>keycloak.token</code>. The interceptor substitutes the real token when
                            sending a request to the trusted API.
                        </p>
                        <pre>
                            <code>{`await keycloak.updateToken(30);
const response = await keycloak.fetch("/api/todos", {
    headers: { Authorization: \`Bearer \${keycloak.token}\` }
});`}</code>
                        </pre>
                        <p>
                            Both the plugin and <code>dpopConfig</code> in <code>keycloak.init()</code>{" "}
                            use <code>auto</code>. When Keycloak issues a DPoP-bound token, the
                            interceptor adds the proof and the API verifies it.
                        </p>
                    </li>
                    <li>
                        <h3>Register one exact redirect URI</h3>
                        <p>
                            For this deployment, set Valid redirect URIs in Keycloak to{" "}
                            <code>{location.origin}/</code>. Even when you start on{" "}
                            <code>/todo-list</code>, oidc-spa remembers where to take you after login.
                            You can remove the wildcard.
                        </p>
                    </li>
                    <li>
                        <h3>Try Back, logout and session expiry</h3>
                        <p>
                            While signed out, open Todos and press Back at the login screen. The{" "}
                            <a href={`${sourceUrl}/src/App.tsx`}>route guard</a> tells oidc-spa to return
                            you to the last public page. Sign in, open a second tab and log out in either
                            tab to see session synchronization.
                        </p>
                        <p>
                            The optional{" "}
                            <a href={`${sourceUrl}/src/components/AutoLogoutWarningOverlay.tsx`}>
                                inactivity warning
                            </a>{" "}
                            uses <code>keycloak.oidc</code> to warn you 30 seconds before automatic
                            logout. You can stay signed in or resume later on the page you left.
                        </p>
                    </li>
                </ol>
            </section>
            <div className="guide-links">
                <a href={`${sourceUrl}/README.md`}>Migration guide</a>
                <a href="https://react-router-declarative.oidc-spa.dev/">
                    React Router Declarative example
                </a>
            </div>
        </article>
    );
}
