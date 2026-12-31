import { Link } from "react-router";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>oidc-spa + React Router Framework</h1>
            <p>
                A Framework-mode SPA with <code>ssr: false</code>, client loaders and actions, and an
                independent Express REST API and tRPC backend. Pages render in the browser; there is no
                per-request server rendering and no prerendering in this reference setup.
            </p>
            <p>
                Register the application's <strong>home URL</strong> as its redirect URI:
                <code> http://app.localhost:3000/</code> locally, or, for example,
                <code> https://mycompany.com/dashboard/</code> when the application basename is
                <code> /dashboard/</code>. No callback route is required.
            </p>
            <div className="example-links">
                <Link to="/todo-list-api">
                    <strong>Todos · API</strong>
                    <span>Client loaders and actions call the Express REST API.</span>
                </Link>
                <Link to="/todo-list-trpc">
                    <strong>Todos · tRPC</strong>
                    <span>The same todos through a typed tRPC client.</span>
                </Link>
                <Link to="/todo-list-admin">
                    <strong>Todo List Admin</strong>
                    <span>Manage todos across users with an admin role.</span>
                </Link>
            </div>
            <section>
                <h2>How the integration works</h2>
                <ol>
                    <li>
                        <p>
                            <a href={`${sourceUrl}/vite.config.ts`}>
                                <code>vite.config.ts</code>
                            </a>{" "}
                            registers the oidc-spa plugin to initialize authentication and browser
                            security before application code runs. Public pages handle{" "}
                            <code>isOidcReady</code> while initialization completes. The default
                            Framework client entry is sufficient.
                        </p>
                    </li>
                    <li>
                        <p>
                            <a href={`${sourceUrl}/app/oidc.ts`}>
                                <code>app/oidc.ts</code>
                            </a>{" "}
                            defines the client user and provider settings. Choose a provider in{" "}
                            <code>.env</code>. The registered redirect URI is the home URL, including the
                            application basename.
                        </p>
                    </li>
                    <li>
                        <p>
                            <code>app/routes.ts</code> discovers file routes and wraps
                            <code> _auth/</code> in a pathless layout. The layout exports{" "}
                            <code>clientMiddleware = [enforceLogin]</code> to require login before child
                            client loaders and actions run.
                        </p>
                    </li>
                    <li>
                        <p>
                            The todo pages use <code>clientLoader</code> and <code>clientAction</code>.
                            These run in the browser and call <code>fetchWithAuth()</code> or tRPC. React
                            Router forms submit client actions and then revalidate loader data.
                        </p>
                    </li>
                    <li>
                        <h3>Assemble the server and choose an entry point</h3>
                        <p>
                            <code>server/handlers/index.ts</code> dispatches standard Web requests to the
                            Express and tRPC Fetch handlers. <code>server/index.ts</code> starts them
                            with srvx, and <code>srvx/static</code> serves the built frontend.
                            <code>api/index-vercel.ts</code> exports the same APIs as a Fetch handler for
                            Vercel, which serves the static frontend separately.
                        </p>
                        <p>
                            <code>server/</code> hosts the independent Express backend. Every REST
                            handler and tRPC procedure validates the access token; admin operations also
                            enforce the role. Both APIs share one todo store. An existing backend can
                            replace this directory without changing the frontend architecture.
                        </p>
                    </li>
                </ol>
            </section>
            <section>
                <h2>Run and deploy</h2>
                <p>
                    Run <code>npm install</code>, then <code>npm run dev</code>. React Router listens on
                    port 3000 and proxies <code>/api</code> to Express on port 3001. Run
                    <code> npm run typecheck</code>, <code>npm run build</code>, and{" "}
                    <code>npm start</code>
                    to check the build and serve the static frontend with its API.
                </p>
                <p>
                    <code>vercel.json</code> deploys <code>build/client</code> to the CDN and adapts
                    Express through <code>api/index-vercel.ts</code>. Other hosts can serve the static
                    files and proxy API requests separately. See the README for provider and API setup.
                </p>
            </section>
            <section>
                <h2>Other Framework setups</h2>
                <p>
                    For static public pages, see{" "}
                    <a href="https://github.com/keycloakify/oidc-spa/tree/main/examples/react-router-framework-prerendered">
                        the prerendered variant
                    </a>
                    . For server loaders/actions and resource routes, see{" "}
                    <a href="https://github.com/keycloakify/oidc-spa/tree/main/examples/react-router-framework-integrated-api">
                        the integrated-API variant
                    </a>
                    , which uses experimental React Router APIs.
                </p>
            </section>
            <footer className="guide-links">
                <a href={`${sourceUrl}/README.md`}>Example README ↗</a>
                <a href={sourceUrl}>Browse source ↗</a>
            </footer>
        </article>
    );
}
