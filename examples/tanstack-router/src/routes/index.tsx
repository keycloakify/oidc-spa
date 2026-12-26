import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({ component: Home });

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/main/examples/tanstack-router";

function Home() {
    return (
        <article className="home-guide">
            <h1>oidc-spa + TanStack Router</h1>
            <p>
                A minimal todo app showing OpenID Connect across the stack. TanStack Router and Vite run
                the SPA; a Node HTTP server hosts an Express REST API and tRPC. Both APIs authenticate
                access tokens and use the same todo store.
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
                delete items through the Express API. Open your <Link to="/account">account page</Link>{" "}
                from the avatar to view your profile and available Keycloak account actions.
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
                            initializes, and the header checks <code>isOidcReady</code> before showing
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
                        <h3>Protect pages with a shared route</h3>
                        <p>
                            <code>src/routes/_authenticated/route.tsx</code> calls{" "}
                            <code>enforceLogin</code> before its children load. Home and inactivity
                            logout remain public. The pathless route adds no URL segment.
                            <code>src/routes/__root.tsx</code> mounts the inactivity warning overlay
                            alongside the page outlet so it can appear on any page.
                        </p>
                        <pre>
                            <code>{`export const Route = createFileRoute("/_authenticated")({
  beforeLoad: enforceLogin
});`}</code>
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
                        <h3>Authenticate each API request</h3>
                        <p>
                            <code>server/oidc.ts</code> shares token validation and the server's user
                            mapping. Express handlers call <code>getUser_express(req, res)</code>; tRPC
                            procedures call <code>getUser_trpc(req)</code>. Each helper rejects
                            unauthenticated requests using its transport's response mechanism.
                        </p>
                        <p>
                            The tRPC client is defined below the component in{" "}
                            <code>todo-list-trpc.tsx</code>. It attaches an access token to requests to{" "}
                            <code>/api/trpc</code> through its header callback. The REST and admin pages
                            use <code>fetchWithAuth()</code> from <code>src/oidc.ts</code>:
                        </p>
                        <pre>
                            <code>{`const response = await fetchWithAuth("/api/express/todos");`}</code>
                        </pre>
                        <p>
                            Every backend operation validates authentication. Express admin handlers also
                            check <code>user.isAdmin</code>, while personal todos are scoped to{" "}
                            <code>user.id</code>. Hiding the Admin link is only a UI convenience. DPoP is
                            handled transparently by oidc-spa's early initialization.
                        </p>
                    </li>
                    <li>
                        <h3>Resume after inactivity logout</h3>
                        <p>
                            The overlay calls <code>useAutoLogout()</code> to show a warning 30 seconds
                            before logout. Its <code>returnToUrl</code> callback points to the public{" "}
                            <code>/inactivity-logout</code> page, with the previous URL in{" "}
                            <code>return_url</code>. TanStack Router checks the path and search
                            parameters when building that URL. The resume link returns to the protected
                            page, where the shared login guard handles sign-in.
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
