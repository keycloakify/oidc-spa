import { Link } from "react-router";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>Step-up authentication with MFA</h1>
            <p>
                This extends the{" "}
                <a href="https://react-router-framework.oidc-spa.dev/">React Router Framework example</a>{" "}
                with an extra check for sensitive actions. A regular sign-in lets you read and add todos.
                Deleting them all requires a second factor.
            </p>
            <ol>
                <li>
                    Open <Link to="/todo-list">Todos</Link>, sign in if prompted, and add a todo.
                </li>
                <li>
                    Open the <Link to="/danger-zone">Danger Zone</Link>. If you haven’t set up a second
                    factor, you’ll go to <Link to="/account">Account</Link> first. Set up a passkey or an
                    authenticator app, then follow the Danger Zone link back.
                </li>
                <li>
                    Use your passkey or enter a code from your authenticator app if prompted. Keycloak
                    can skip this step if you recently completed MFA.
                </li>
                <li>
                    Choose <strong>Delete all my todos</strong> to clear your list. Opening the Danger
                    Zone alone won’t delete anything.
                </li>
            </ol>
            <h2>How it works</h2>
            <p>
                The route checks your ID token for <code>acr: "eidas2"</code>. If you haven’t reached
                that authentication level, it calls <code>oidc.startAuthorization()</code> to request it
                from Keycloak.
            </p>
            <p>
                The Express API checks the same claim in your <strong>access token</strong>. Even if you
                call the API directly, it refuses to delete your todos without that level.
            </p>
        </article>
    );
}
