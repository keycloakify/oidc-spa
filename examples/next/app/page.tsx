import Link from "next/link";

const sourceUrl = "https://github.com/keycloakify/oidc-spa/blob/main/examples/next";

export default function HomePage() {
    return (
        <article className="home-guide">
            <h1>oidc-spa + Next.js</h1>
            <p>
                A minimal todo app showing OpenID Connect across the stack. The browser handles sign-in;
                the backend validates access tokens and gives your handlers a typed user.
            </p>
            <p>
                Next.js renders public content on the server, with the frontend and backend in one
                project. Only authentication-dependent components wait for browser auth to initialize.
                Server-rendered pages do not have access to the browser session; authenticated data comes
                from browser requests.
            </p>
            <p>
                Browser authentication and API token validation are configured independently. The
                included backend uses <code>oidc-spa/server</code>; your existing API can use its own
                validation implementation.
            </p>
            <div className="example-links">
                <Link href="/todo-list-trpc">
                    <strong>Todos with tRPC</strong>
                    <span>Load and add your personal todos with authenticated tRPC calls.</span>
                </Link>
                <Link href="/todo-list-api">
                    <strong>Todos with fetch</strong>
                    <span>Use ordinary HTTP requests with Next.js Route Handlers.</span>
                </Link>
                <Link href="/todo-list-rsc">
                    <strong>Todos with React Server Components</strong>
                    <span>
                        Render your todos as Markdown on the server without shipping the parser to the
                        browser.
                    </span>
                </Link>
            </div>
            <p>
                This example follows the TanStack Start example, comparing tRPC, Next.js Route Handlers,
                and Markdown rendered through a Server Function. All three use the same per-user todo
                storage. The <Link href="/todo-list-admin">admin page</Link> lists todos grouped by user
                and lets admins delete items. Open your <Link href="/account">account page</Link> from
                the avatar to view your profile and available account actions.
            </p>
            <section aria-labelledby="integration-heading">
                <h2 id="integration-heading">How the integration is set up</h2>
                <ol>
                    <li>
                        <h3>Initialize auth before rendering the app</h3>
                        <p>
                            <a href={`${sourceUrl}/next.config.ts`}>
                                <code>next.config.ts</code>
                            </a>{" "}
                            uses <code>withOidcSpa</code> from <code>oidc-spa/nextjs-plugin</code> to
                            inject early initialization with DPoP and browser runtime freeze before
                            hydration. It also generates the callback proxy, making Next render the
                            return destination after login to match the URL restored by early
                            initialization. No client instrumentation or proxy setup is needed.
                        </p>
                    </li>
                    <li>
                        <h3>Define the user your app needs</h3>
                        <p>
                            <a href={`${sourceUrl}/lib/oidc.tsx`}>
                                <code>lib/oidc.tsx</code>
                            </a>{" "}
                            uses <code>oidc-spa/nextjs</code>. <code>withUser()</code> maps token claims
                            to <code>User_client</code>, the profile returned by <code>useOidc()</code>:
                            a display name, email, avatar, and admin navigation flag.{" "}
                            <code>createUtils()</code> exports the hooks, initialization gate, and login
                            guard used by the UI.
                        </p>
                    </li>
                    <li>
                        <h3>Choose a provider through configuration</h3>
                        <p>
                            Edit{" "}
                            <a href={`${sourceUrl}/.env`}>
                                <code>.env</code>
                            </a>{" "}
                            and choose <code>NEXT_PUBLIC_OIDC_PROVIDER</code>. This example includes
                            Keycloak, Auth0, Microsoft Entra ID, and mock mode.
                            <code> Keycloak2</code> demonstrates token introspection instead of offline
                            JWT validation. The pages and backend handlers stay the same across
                            providers.
                        </p>
                        <p>
                            <code>withRuntimeConfigs()</code> accepts a configuration object or a
                            synchronous or asynchronous getter. The browser configuration lives in{" "}
                            <code>lib/oidc.tsx</code>. This example reads environment variables; you can
                            supply settings from your own configuration source.
                        </p>
                        <p>
                            Server validation is configured separately in{" "}
                            <a href={`${sourceUrl}/lib/server/oidc.ts`}>
                                <code>lib/server/oidc.ts</code>
                            </a>
                            . Next.js embeds <code>NEXT_PUBLIC_*</code> values at build time, so
                            configure them before building and rebuild when those public settings change.
                            Introspection credentials use server-only environment variables.
                        </p>
                        <p className="guide-note">
                            To explore locally without an identity provider, set{" "}
                            <code>NEXT_PUBLIC_OIDC_PROVIDER=mock</code>. The example starts with a
                            signed-in mock admin user. Restart the development server after changing
                            providers.
                        </p>
                    </li>
                    <li>
                        <h3>Protect pages and send authenticated tRPC requests</h3>
                        <p>
                            The{" "}
                            <a href={`${sourceUrl}/app/(protected)/layout.tsx`}>
                                protected route layout
                            </a>{" "}
                            uses <code>withLoginEnforced</code> to require sign-in for the todo, admin,
                            chat, and account pages. The header gates its auth controls separately.
                            Public content stays outside the gates. Backend requests are protected
                            independently.
                        </p>
                        <p>
                            <a href={`${sourceUrl}/app/(protected)/todo-list-trpc/page.tsx`}>
                                <code>todo-list-trpc/page.tsx</code>
                            </a>{" "}
                            obtains an access token with <code>getOidc()</code> and attaches it to tRPC
                            requests as an <code>Authorization: Bearer …</code> header. In{" "}
                            <a href={`${sourceUrl}/app/api/trpc/[trpc]/route.ts`}>
                                <code>app/api/trpc/[trpc]/route.ts</code>
                            </a>
                            , each handler calls <code>getUser_trpc(req)</code> to authenticate the
                            request:
                        </p>
                        <pre>
                            <code>{`list: t.procedure.query(async ({ ctx: { req } }) => {
  const user = await getUser_trpc(req);
  return getTodosStore().readTodos({ userId: user.id });
})`}</code>
                        </pre>
                        <p>
                            The list and add procedures scope data to <code>user.id</code>. Todos use the
                            same simple storage model as the TanStack Start example: local JSON files by
                            default, or Upstash Redis when configured.
                        </p>
                    </li>
                    <li>
                        <h3>Use Next.js Route Handlers with fetch</h3>
                        <p>
                            The included backend defines its own user model in{" "}
                            <a href={`${sourceUrl}/lib/server/oidc.ts`}>
                                <code>lib/server/oidc.ts</code>
                            </a>
                            . It validates the access token claims and maps them to{" "}
                            <code>User_server</code>: an <code>id</code> and <code>isAdmin</code>.
                            Server-only modules keep token validation and API credentials out of the
                            browser.
                        </p>
                        <p>
                            The{" "}
                            <a href={`${sourceUrl}/app/(protected)/todo-list-api/page.tsx`}>
                                API todo page
                            </a>{" "}
                            uses <code>fetchWithAuth()</code> from <code>lib/oidc.tsx</code> to attach
                            the access token to ordinary fetch requests. The{" "}
                            <a href={`${sourceUrl}/app/api/todos/route.ts`}>
                                <code>/api/todos</code> Route Handler
                            </a>{" "}
                            exports <code>GET</code> to list your todos and <code>POST</code> to add one.
                            Both handlers call <code>getUser_next(req)</code> and return its error
                            response if authentication fails:
                        </p>
                        <pre>
                            <code>{`const user = await getUser_next(req);
if (user instanceof Response) return user;
const todos = await getTodosStore().readTodos({ userId: user.id });
return Response.json(todos);`}</code>
                        </pre>
                        <p>
                            The auth helpers share token validation and user mapping in{" "}
                            <code>lib/server/oidc.ts</code>.<code>getUser_next()</code> returns HTTP
                            error responses; <code>getUser_trpc()</code>
                            throws tRPC errors. Both todo pages read and update the same data.
                        </p>
                    </li>
                    <li>
                        <h3>Authorize admin operations on the server</h3>
                        <p>
                            The{" "}
                            <a href={`${sourceUrl}/app/(protected)/todo-list-admin/page.tsx`}>
                                admin page
                            </a>{" "}
                            lists todos grouped by user ID and lets admins delete items. Both handlers
                            call the REST API, whose handlers authenticate the request and check the
                            admin role:
                        </p>
                        <pre>
                            <code>{`const user = await getUser_next(req);
if (user instanceof Response) return user;
if (!user.isAdmin) return new Response(null, { status: 403 });
return Response.json(await getTodosStore().readAllTodos());`}</code>
                        </pre>
                        <p>
                            The browser uses <code>canSeeAdminNavigation</code> to show the Admin link.
                            The server independently checks <code>user.isAdmin</code> before allowing
                            either operation. The{" "}
                            <a href={`${sourceUrl}/app/(protected)/account/page.tsx`}>account page</a>{" "}
                            displays the mapped profile and offers Keycloak account actions when
                            available.
                        </p>
                    </li>
                    <li>
                        <h3>Resume after inactivity logout</h3>
                        <p>
                            <code>AutoLogoutWarningOverlay</code> displays the countdown before automatic
                            logout. The <code>autoLogout_returnToUrl</code> setting in{" "}
                            <code>lib/oidc.tsx</code> sends the user to the public{" "}
                            <a href={`${sourceUrl}/app/inactivity-logout/page.tsx`}>
                                inactivity logout page
                            </a>
                            , saving the previous URL in the <code>return_url</code> search parameter.
                        </p>
                        <p>
                            Its “Resume to where I was” link returns to the saved URL. The protected
                            layout starts sign-in if needed, so this page does not need its own login
                            logic.
                        </p>
                    </li>
                </ol>
            </section>
            <footer className="guide-links">
                <a href="https://docs.oidc-spa.dev/">oidc-spa documentation ↗</a>
                <a href="https://github.com/keycloakify/oidc-spa/tree/main/examples/next">
                    Browse the example source ↗
                </a>
            </footer>
        </article>
    );
}
