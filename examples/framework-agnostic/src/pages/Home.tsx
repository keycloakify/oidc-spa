import { Link } from "react-router";

export default function Home() {
    return (
        <article className="home-guide">
            <h1>Using oidc-spa as a standalone library</h1>
            <p>
                This version of the React Router Declarative example uses <code>oidc-spa/client</code>{" "}
                directly. Vite builds the app and React renders it. You can use the same OIDC client with
                a different build tool or UI framework.
            </p>
            <div className="example-links">
                <Link to="/todo-list">
                    <strong>Open your todos</strong>
                    <span>Sign in to read and add todos through a protected Express API.</span>
                </Link>
            </div>
            <section>
                <h2>How the app starts</h2>
                <ol>
                    <li>
                        <h3>Run early initialization</h3>
                        <p>
                            <code>index.html</code> loads <code>src/main.pre.ts</code> first. It calls{" "}
                            <code>oidcEarlyInit()</code> and imports the application only when{" "}
                            <code>shouldLoadApp</code> is true. This lets a hidden iframe process a
                            silent sign-in response without rendering the app.
                        </p>
                    </li>
                    <li>
                        <h3>Resolve the session before rendering</h3>
                        <p>
                            In <code>src/main.tsx</code>, we await <code>initOidc()</code> before
                            rendering React. It calls <code>getOidc()</code> and, for a signed-in user,
                            awaits <code>oidc.getUser()</code>. Even public pages wait for this step.
                        </p>
                    </li>
                    <li>
                        <h3>Read the login state and subscribe to profile changes</h3>
                        <p>
                            Login and logout reload the page, so{" "}
                            <code>getOidcSync().isUserLoggedIn</code> stays constant while the app runs.
                            Profile details can change when tokens are renewed. Our local{" "}
                            <code>useUser()</code> hook keeps the avatar current.
                        </p>
                    </li>
                    <li>
                        <h3>Protect the todo and account pages</h3>
                        <p>
                            In <code>src/oidc.tsx</code>, our own <code>withLoginEnforced</code> wraps
                            the protected routes. The browser is already at the requested URL when the
                            guard runs. The API independently validates the access token sent by{" "}
                            <code>fetchWithAuth()</code>.
                        </p>
                    </li>
                </ol>
            </section>
            <p className="guide-note">
                Using Vite? You can also pair <code>oidc-spa/client</code> with the oidc-spa Vite plugin.
                It handles early initialization for you.
            </p>
        </article>
    );
}
