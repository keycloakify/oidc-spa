import { Link } from "react-router";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>Step-up authentication with MFA</h1>
            <p>
                Sign in as usual. Keycloak asks for a second factor only when you open the Danger Zone.
            </p>
            <ol>
                <li>
                    Sign in with GitHub. If you haven’t registered a passkey yet, open{" "}
                    <Link to="/account">Account</Link> and choose <strong>Configure a passkey</strong>.
                </li>
                <li>
                    Open <Link to="/todo-list-api">Todos</Link> and add a todo.
                </li>
                <li>
                    Open the <Link to="/danger-zone">Danger Zone</Link>. If your ID token doesn’t already
                    have <code>acr: "eidas2"</code>, the route asks Keycloak for that authentication
                    level before showing the page.
                </li>
                <li>
                    Choose <strong>Delete all my todos</strong>. The Express API checks <code>acr</code>{" "}
                    in your access token before deleting your todos.
                </li>
            </ol>
            <p>
                Keycloak must be configured to require MFA for <code>eidas2</code>. If your session
                already meets that requirement, you may not see another prompt.
            </p>
            <p>
                For general setup, see the{" "}
                <a href="https://react-router-framework.oidc-spa.dev/">React Router Framework example</a>
                .
            </p>
        </article>
    );
}
