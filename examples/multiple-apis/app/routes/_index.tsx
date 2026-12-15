import { Link } from "react-router";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/v11_overhaul/examples/multiple-apis";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>One sign-in, six APIs</h1>
            <p>
                Add a todo through Express, then open the list through NestJS. Both APIs read the same
                store, but each requires an access token issued for its own audience.
            </p>
            {import.meta.env.VITE_OIDC_PROVIDER === "mock" && (
                <p className="guide-note">Mock mode uses a fixed user and skips token validation.</p>
            )}
            <div className="example-links">
                <Link to="/todo-list-express">
                    <strong>Todos · Express</strong>
                    <span>
                        <code>/api/express/todos</code>
                    </span>
                </Link>
                <Link to="/todo-list-koa">
                    <strong>Todos · Koa</strong>
                    <span>
                        <code>/api/koa/todos</code>
                    </span>
                </Link>
                <Link to="/todo-list-fastify">
                    <strong>Todos · Fastify</strong>
                    <span>
                        <code>/api/fastify/todos</code>
                    </span>
                </Link>
                <Link to="/todo-list-hono">
                    <strong>Todos · Hono</strong>
                    <span>
                        <code>/api/hono/todos</code>
                    </span>
                </Link>
                <Link to="/todo-list-nestjs">
                    <strong>Todos · NestJS</strong>
                    <span>
                        <code>/api/nestjs/todos</code>
                    </span>
                </Link>
                <Link to="/todo-list-trpc">
                    <strong>Todos · tRPC</strong>
                    <span>
                        <code>/api/tRPC</code>
                    </span>
                </Link>
            </div>
            <section>
                <h2>Follow a request to Express</h2>
                <ol>
                    <li>
                        <h3>Choose the API</h3>
                        <p>
                            The{" "}
                            <a href={`${sourceUrl}/app/routes/_auth/todo-list-express.tsx`}>
                                Express page
                            </a>{" "}
                            calls <code>fetchWithAuth_express("/api/express/todos")</code>. Each page
                            uses a different fetch helper from{" "}
                            <a href={`${sourceUrl}/app/oidc.ts`}>
                                <code>app/oidc.ts</code>
                            </a>
                            .
                        </p>
                    </li>
                    <li>
                        <h3>Request a token for that API</h3>
                        <p>
                            The helper passes the target API to <code>oidc.getAccessToken()</code>.
                            Keycloak uses an optional client scope, Auth0 uses an audience, and Microsoft
                            Entra ID uses a delegated scope.
                        </p>
                        <pre>
                            <code>{`// Keycloak
await oidc.getAccessToken({ scopes: ["resource:todo-api-express"] });

// Auth0
await oidc.getAccessToken({
    authorizationParams: { audience: "${import.meta.env.VITE_AUTH0_EXPRESS_API_IDENTIFIER}" }
});

// Microsoft Entra ID
await oidc.getAccessToken({ scopes: ["profile", "${
                                import.meta.env.VITE_ENTRA_EXPRESS_API_SCOPE
                            }"] });`}</code>
                        </pre>
                    </li>
                    <li>
                        <h3>Validate the token in Express</h3>
                        <p>
                            The{" "}
                            <a href={`${sourceUrl}/server/handlers/todos-express/index.ts`}>
                                Express handler
                            </a>{" "}
                            calls <code>getUser_express(req, res)</code>. Its{" "}
                            <a href={`${sourceUrl}/server/handlers/todos-express/oidc.ts`}>
                                <code>oidc.ts</code>
                            </a>{" "}
                            configures <code>oidc-spa/server</code> with the Express audience. A token
                            issued only for NestJS will get a <code>401</code>.
                        </p>
                    </li>
                </ol>
            </section>
            <p className="guide-links">
                <a href={`${sourceUrl}/README.md`}>Compare all six integrations</a>
                <a href="https://github.com/keycloakify/oidc-spa/tree/v11_overhaul/examples/react-router-framework">
                    General React Router setup
                </a>
            </p>
        </article>
    );
}
