import { Link } from "react-router";

const referenceUrl = "https://github.com/keycloakify/oidc-spa/tree/main/examples/react-router-framework";
const sourceUrl = `${referenceUrl}-integrated-api`;

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>React Router Framework: integrated API</h1>
            <p>
                Start with the <a href={`${referenceUrl}/README.md`}>reference Framework example</a>
                for authentication, provider setup and the todo app. This variant hosts the backend
                inside React Router instead of running a separate Express API.
            </p>
            <p>
                The redirect URI is still the <strong>application home URL</strong>, for example
                <code> http://app.localhost:3000/</code>. This variant does not enable prerendering.
            </p>
            <div className="example-links">
                <Link to="/todo-list-server-loader">
                    <strong>Todos · Server loader</strong>
                    <span>Native server loader/action and React Router Form.</span>
                </Link>
                <Link to="/todo-list-api">
                    <strong>Todos · API</strong>
                    <span>A client loader calls a JSON resource route.</span>
                </Link>
                <Link to="/todo-list-trpc">
                    <strong>Todos · tRPC</strong>
                    <span>A client loader calls tRPC through a resource route.</span>
                </Link>
            </div>
            <section>
                <h2>What changes</h2>
                <ul>
                    <li>
                        <code>ssr: "unstable_api-only"</code> builds a static frontend shell while
                        retaining a runtime server for loaders, actions and route discovery.
                    </li>
                    <li>
                        <code>app/.server/</code> owns server authentication and the shared todo store.{" "}
                        <code>app/routes/api/</code> exposes REST and tRPC through resource routes, whose
                        modules export server handlers without a UI component.
                    </li>
                    <li>
                        <code>app/entry.client.tsx</code> supplies <code>unstable_fetch</code> to
                        <code> HydratedRouter</code>. It waits for OIDC and attaches the current access
                        token to native server-loader and action requests.
                    </li>
                    <li>
                        The server-loader todo page uses native <code>loader</code> / <code>action</code>
                        exports. The API and tRPC pages use <code>clientLoader</code>. All three styles
                        authenticate on the server and share their todos.
                    </li>
                    <li>
                        <code>npm run dev</code> runs one Framework development server.
                        <code> npm start</code> uses the built-in <code>react-router-serve</code>. On
                        Vercel, <code>api/index.js</code> and <code>vercel.json</code> dispatch backend
                        requests while the frontend remains static.
                    </li>
                </ul>
            </section>
            <section>
                <h2>Compatibility and limitations</h2>
                <p>
                    This setup requires <strong>React Router 8.5 or newer</strong>; the example pins
                    8.5.3. API-only mode and custom router fetch are experimental and may change in minor
                    or patch releases. The plugin also relies on generated-framework internals to
                    initialize OIDC before application code and support resource dispatch.
                </p>
                <p>
                    The generated production handler is Node-oriented. Use <code>npm start</code>
                    for production testing: <code>vite preview</code> does not currently dispatch
                    resource routes correctly. Native browser data-prefetch hints cannot attach the
                    custom fetch's bearer header. <code>ssr: true</code> and RSC Framework mode are not
                    supported by this integration.
                </p>
            </section>
            <section>
                <h2>Add prerendering</h2>
                <p>
                    Follow <a href={`${referenceUrl}-prerendered/README.md`}>the prerendered variant</a>
                    while keeping API-only mode and the custom fetch. Select public pages to prerender,
                    register <code>/openid-callback/</code>, and route that callback and frontend misses
                    to <code>__spa-fallback.html</code>. Keep backend requests on the server.
                </p>
            </section>
            <footer className="guide-links">
                <a href={`${sourceUrl}/README.md`}>Variant README ↗</a>
                <a href={`${referenceUrl}/README.md`}>Reference setup ↗</a>
            </footer>
        </article>
    );
}
