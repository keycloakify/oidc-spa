import { Link } from "react-router";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-data";

export default function Home() {
    return (
        <article className="home-guide">
            <h1>oidc-spa + React Router · Data mode</h1>
            <p>
                A minimal todo app showing OpenID Connect across the stack. React Router data mode and
                Vite run the SPA; A Node HTTP server hosts an Express REST API and tRPC. Both APIs
                authenticate access tokens and use the same todo store.
            </p>
            <div className="example-links">
                <Link to="/todo-list-trpc">
                    <strong>Todo List · tRPC</strong>
                    <span>Load and add your personal todos with a typed API client.</span>
                </Link>
                <Link to="/todo-list-api">
                    <strong>Todo List · API</strong>
                    <span>The same todos, using fetch and ordinary Express handlers.</span>
                </Link>
            </div>
            <p>
                The <Link to="/todo-list-admin">admin page</Link> groups todos by user and lets admins
                delete items. Open your <Link to="/account">account page</Link> from the avatar to view
                your profile and available Keycloak account actions.
            </p>
            <section aria-labelledby="integration-heading">
                <h2 id="integration-heading">How the integration is set up</h2>
                <ol>
                    <li>
                        <h3>Initialize authentication before loading the app</h3>
                        <p>
                            <a href={`${sourceUrl}/vite.config.ts`}>
                                <code>vite.config.ts</code>
                            </a>{" "}
                            registers the oidc-spa Vite plugin with browser runtime protection and DPoP.
                            Early initialization runs before application code, and can skip loading the
                            app in the authentication callback iframe. Public pages render while OIDC
                            initializes; the header checks <code>isOidcReady</code> before displaying
                            authentication controls.
                        </p>
                    </li>
                    <li>
                        <h3>Define the user your application needs</h3>
                        <p>
                            <a href={`${sourceUrl}/src/oidc.ts`}>
                                <code>src/oidc.ts</code>
                            </a>{" "}
                            uses <code>oidc-spa/react</code>. <code>withUser()</code> maps token claims
                            to a display name, email, avatar, and admin navigation flag. Components
                            receive this model through <code>useOidc()</code>.
                        </p>
                    </li>
                    <li>
                        <h3>Choose a provider through configuration</h3>
                        <p>
                            Edit{" "}
                            <a href={`${sourceUrl}/.env`}>
                                <code>.env</code>
                            </a>{" "}
                            and choose <code>VITE_OIDC_PROVIDER</code>: Keycloak, Auth0, Microsoft Entra
                            ID, or mock mode. <code>Keycloak2</code> demonstrates token introspection
                            instead of offline JWT validation. The pages and API handlers stay the same.
                        </p>
                        <p>
                            The browser reads <code>import.meta.env.VITE_*</code>; Vite embeds those
                            values at build time. Restart development or rebuild after changing them.
                            <a href={`${sourceUrl}/server/oidc.ts`}>
                                {" "}
                                <code>server/oidc.ts</code>
                            </a>{" "}
                            configures token validation independently using <code>process.env</code>.
                            Introspection secrets and KV credentials have no public prefix.
                        </p>
                        <p className="guide-note">
                            Set <code>VITE_OIDC_PROVIDER=mock</code> to explore without an identity
                            provider. The example starts with a signed-in mock admin user.
                        </p>
                    </li>
                    <li>
                        <h3>Protect pages before their loaders run</h3>
                        <p>
                            <code>src/router.tsx</code> groups protected pages under a pathless route.
                            Its middleware calls <code>enforceLogin(args)</code> before child loaders and
                            actions run. A parent loader would not provide this ordering, because loaders
                            run in parallel. The root layout mounts the inactivity warning overlay on
                            every page; home and inactivity logout remain public.
                        </p>
                        <pre>
                            <code>{`middleware: [
  async (args, next) => {
    await enforceLogin(args);
    return next();
  }
]`}</code>
                        </pre>
                    </li>
                    <li>
                        <h3>Assemble the server and choose an entry point</h3>
                        <p>
                            <a href={`${sourceUrl}/server/handlers/index.ts`}>
                                <code>server/handlers/index.ts</code>
                            </a>{" "}
                            dispatches standard Web <code>Request</code> objects to the Express and tRPC
                            handlers by their path prefixes. Each handler returns a <code>Response</code>
                            .
                        </p>
                        <p>
                            <a href={`${sourceUrl}/server/index.ts`}>
                                <code>server/index.ts</code>
                            </a>{" "}
                            starts the server with <code>srvx</code> for development or self hosting.
                            With <code>--api-only</code>, it listens on port 3001 while Vite serves the
                            frontend on port 3000. Without that flag, it also serves the built SPA on
                            port 3000.{" "}
                            <a href={`${sourceUrl}/api/index-vercel.ts`}>
                                <code>api/index-vercel.ts</code>
                            </a>{" "}
                            exports a <code>fetch</code> handler for Vercel, without calling{" "}
                            <code>listen()</code>.
                        </p>
                    </li>
                    <li>
                        <h3>Authenticate both API implementations</h3>
                        <p>
                            The tRPC client attaches an access token to requests to{" "}
                            <code>/api/trpc</code>. Its procedures call <code>getUser_trpc(req)</code> in
                            the handler. The Express implementation uses <code>/api/express/todos</code>{" "}
                            and calls getUser_express(req, res) from server/oidc.ts. The client uses{" "}
                            <code>fetchWithAuth()</code> from <code>src/oidc.ts</code> to attach its
                            access token:
                        </p>
                        <pre>
                            <code>{`const response = await fetchWithAuth("/api/express/todos");`}</code>
                        </pre>
                        <p>
                            Page loaders fetch todos, and React Router forms submit to client-side
                            actions. Those actions call the API, then React Router revalidates loader
                            data. These loaders and actions execute in the browser; the Express handlers
                            and tRPC procedures execute on the server.
                        </p>
                        <p>
                            Every backend operation validates authentication. REST admin handlers also
                            check <code>user.isAdmin</code>, while personal todos are scoped to{" "}
                            <code>user.id</code>. Hiding the Admin link is only a UI convenience. DPoP is
                            handled transparently by oidc-spa's early initialization.
                        </p>
                    </li>
                    <li>
                        <h3>Resume after inactivity logout</h3>
                        <p>
                            <code>autoLogout_returnToUrl</code> sends expired sessions to the public{" "}
                            <code>/inactivity-logout</code> page, with the previous URL in{" "}
                            <code>return_url</code>. The resume link returns to the protected page, where
                            the shared login guard handles sign-in.
                        </p>
                    </li>
                </ol>
            </section>
            <footer className="guide-links">
                <a href="https://docs.oidc-spa.dev/">oidc-spa documentation ↗</a>
                <a href={sourceUrl}>Browse the example source ↗</a>
            </footer>
        </article>
    );
}
