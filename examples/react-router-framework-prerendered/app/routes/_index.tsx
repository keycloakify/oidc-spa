import { Link } from "react-router";

const referenceUrl = "https://github.com/keycloakify/oidc-spa/tree/main/examples/react-router-framework";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>React Router Framework: prerendered frontend</h1>
            <p>
                <strong>Register the dedicated callback URL with your identity provider:</strong>
                <code> http://app.localhost:3000/openid-callback/</code> for development, or
                <code> https://your-app.example/openid-callback/</code> in production. The{" "}
                <a href={`${referenceUrl}/README.md`}>reference example</a> uses the home URL instead.
            </p>
            <p>
                Include the application basename: with <code>basename: "/dashboard/"</code>, register
                <code> https://mycompany.com/dashboard/openid-callback/</code>. Keep
                <code> redirectUriPath: "/openid-callback/"</code>; it is relative to that basename. No
                callback route needs to be created in the application.
            </p>
            <div className="example-links">
                <Link to="/todo-list-api">
                    <strong>Todos · API</strong>
                    <span>Client-side page with the same independent Express API.</span>
                </Link>
                <Link to="/todo-list-trpc">
                    <strong>Todos · tRPC</strong>
                    <span>Client-side page using the typed API.</span>
                </Link>
            </div>
            <section>
                <h2>What changes from the reference</h2>
                <ul>
                    <li>
                        <code>ssr: false</code> stays enabled.{" "}
                        <code>prerender: ["/", "/inactivity-logout"]</code>
                        produces public page HTML at build time. Protected routes stay client-rendered.
                    </li>
                    <li>
                        The oidc-spa plugin sets <code>enableRoutingCookie: false</code> and
                        <code> redirectUriPath: "/openid-callback/"</code>. Callbacks receive a common
                        shell, and early initialization restores the return URL before loading the app.
                    </li>
                    <li>
                        Because the home is prerendered, React Router generates
                        <code> __spa-fallback.html</code> for other frontend URLs. The root's empty
                        <code> HydrateFallback</code> keeps it free of application UI.
                    </li>
                    <li>
                        Public pages must render correctly at build time, without browser APIs or
                        visitor-specific values. Defer those pieces with a client-ready boundary and
                        useful static content. The inactivity page resolves its return link in
                        <code> useEffect</code> after the initial render.
                    </li>
                    <li>
                        Frontend files are static; the Express/tRPC API is the same separate backend as
                        in the reference. Run <code>npm run typecheck</code>,<code> npm run build</code>,
                        then <code>npm start</code> to inspect both locally.
                    </li>
                </ul>
            </section>
            <section>
                <h2>CDN routing</h2>
                <p>
                    This example targets Vercel but can be adapted to another CDN. The application owns{" "}
                    <code>vercel.json</code>; the plugin does not generate deployment rules. Serve
                    existing pages and assets first, proxy <code>/api/*</code> to the backend, and use{" "}
                    <code>__spa-fallback.html</code> for frontend misses.
                </p>
                <p>
                    OIDC adds one constraint: GET/HEAD requests to <code>/openid-callback/</code>
                    must internally serve <code>/__spa-fallback.html</code>, preserving the callback URL
                    and trailing slash. The explicit callback rule takes precedence over files.
                </p>
            </section>
            <section>
                <h2>Combine with Framework server features</h2>
                <p>
                    The same prerendering and callback changes can be applied to
                    <a href={`${referenceUrl}-integrated-api/README.md`}> the integrated-API variant</a>.
                    Keep <code>ssr: "unstable_api-only"</code>, its custom router fetch and backend
                    dispatch rules. That combination retains the integrated variant's unstable APIs.
                </p>
            </section>
            <footer className="guide-links">
                <a href={`${referenceUrl}-prerendered/README.md`}>Variant README ↗</a>
                <a href={`${referenceUrl}/README.md`}>Reference setup ↗</a>
            </footer>
        </article>
    );
}
