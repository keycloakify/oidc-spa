import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  template: `
    <article class="home-guide">
      <h1>oidc-spa + Angular</h1>
      <p>
        A minimal Angular app showing OpenID Connect and authenticated HTTP requests. An Express API
        is included to make the demo runnable. You can use the Angular integration with your
        existing API and its own token validation.
      </p>
      <div class="example-links">
        <a routerLink="/todo-list">
          <strong>Try the todo list</strong>
          <span>Load and add your own todos with Angular's <code>HttpClient</code>.</span>
        </a>
        <a routerLink="/todo-list-admin">
          <strong>Explore admin access</strong>
          <span
            >View todos grouped by user and delete items with server-enforced authorization.</span
          >
        </a>
      </div>
      <p>You can also explore your <a routerLink="/account">account page</a> using the avatar.</p>

      <section aria-labelledby="integration-heading">
        <h2 id="integration-heading">How the integration is set up</h2>
        <ol>
          <li>
            <h3>Render while authentication initializes</h3>
            <p>
              <a [href]="sourceUrl + '/src/main.earlyInit.ts'"
                ><code>src/main.earlyInit.ts</code></a
              >
              calls <code>oidcEarlyInit()</code> with DPoP enabled, then dynamically imports
              <code>src/main.ts</code> to bootstrap Angular. <code>provideOidc()</code> in
              <a [href]="sourceUrl + '/src/app/app.config.ts'"><code>app.config.ts</code></a>
              starts authentication while Angular renders public pages. The header checks
              <code>isOidcReady</code> before showing authentication controls. This example renders
              in the browser.
            </p>
          </li>
          <li>
            <h3>Define the user your app needs</h3>
            <p>
              <a [href]="sourceUrl + '/src/app/oidc.ts'"><code>src/app/oidc.ts</code></a>
              uses <code>withUser()</code> to map token claims to <code>User_client</code>: a
              display name, email, avatar and admin navigation flag. Components use
              <code>injectOidc()</code> to access authentication state and the reactive
              <code>user()</code> signal. The header handles login, registration and logout; the
              account page offers Keycloak account actions when available.
            </p>
          </li>
          <li>
            <h3>Configure browser authentication</h3>
            <p>
              In <a [href]="sourceUrl + '/src/app/oidc.ts'"><code>oidc.ts</code></a
              >, pass a configuration object or a synchronous or asynchronous getter to
              <code>withRuntimeConfigs()</code>. For fixed settings, you can pass the object
              directly.
            </p>
            <pre><code [textContent]="configurationExample"></code></pre>
            <p>
              When Angular starts the app, <code>provideOidc()</code> runs the getter in the
              application's injection context. This example calls
              <code>inject(HttpClient)</code> before the first <code>await</code> to fetch public
              settings from <code>/api/env/oidc-client</code>. You can also use Angular environment
              files or an existing configuration service.
            </p>
            <p>
              Choose <code>OIDC_PROVIDER</code> in <code>.env</code>: Keycloak, Auth0, Microsoft
              Entra ID, or mock mode. <code>Keycloak2</code> demonstrates introspection in the
              included backend. Restart Express and reload the page after changing providers. The
              routes and components stay the same, without rebuilding Angular.
            </p>
            <p class="guide-note">
              To explore without an identity provider, set <code>OIDC_PROVIDER=mock</code>. The
              example starts with a signed-in mock admin user.
            </p>
          </li>
          <li>
            <h3>Protect pages and opt requests into authentication</h3>
            <p>
              <a [href]="sourceUrl + '/src/app/app.routes.ts'"><code>app.routes.ts</code></a>
              groups the account and todo pages under one parent with
              <code>canActivateChild: [enforceLoginGuard]</code>. Their definitions live in
              <a [href]="sourceUrl + '/src/app/pages/protected/protected.routes.ts'"
                ><code>protected.routes.ts</code></a
              >. Add protected pages there to inherit the guard; their URLs do not include
              <code>protected</code>. The admin route also checks
              <code>canSeeAdminNavigation</code>, showing an alert and redirecting home when access
              is denied.
            </p>
            <p>
              When authentication cannot be initialized, the guard throws an
              <code>OidcInitializationError</code>. The router's
              <code>withNavigationErrorHandler()</code> in <code>app.config.ts</code> displays an
              alert with the error message and redirects home.
            </p>
            <p>
              In <a [href]="sourceUrl + '/src/app/app.config.ts'"><code>app.config.ts</code></a
              >, the interceptor attaches an access token to requests for the todo API when one is
              available.
            </p>
            <pre><code [textContent]="interceptorExample"></code></pre>
            <p>
              <a [href]="sourceUrl + '/src/app/services/todo.service.ts'"
                ><code>TodoService</code></a
              >
              uses plain <code>HttpClient</code> calls. The public request to
              <code>/api/env/oidc-client</code> bypasses the interceptor's token lookup because
              authentication needs those settings to initialize.
            </p>
          </li>
          <li>
            <h3>Assemble the server and choose an entry point</h3>
            <p>
              <code>server/handlers/index.ts</code> routes requests using each handler's
              <code>BASE_PATH</code>. <code>env.ts</code> serves public OIDC settings and
              <code>todos.ts</code> handles protected todo requests.
              <code>server/index.ts</code> starts the server with srvx, on port 3001 with
              <code>--api-only</code> or port 3000 with the built frontend. The static handler uses
              <code>srvx/static</code> for files and the SPA fallback.
              <code>api/index-vercel.ts</code> exports a Fetch handler for the same API; Vercel
              serves the static frontend separately.
            </p>
          </li>
          <li>
            <h3>Validate tokens and authorize operations on the server</h3>
            <p>
              The included Express backend configures token validation separately in
              <a [href]="sourceUrl + '/server/oidc.ts'"><code>server/oidc.ts</code></a
              >. It uses <code>extractRequestAuthContext()</code> and
              <code>validateAndGetAccessTokenClaims()</code> from <code>oidc-spa/server</code>. It
              validates bearer tokens or DPoP proofs, then maps the claims to the backend user:
              <code>User_server</code>, with <code>id</code> and <code>isAdmin</code>. Your backend
              can keep its own validation implementation; using <code>oidc-spa/angular</code> does
              not require <code>oidc-spa/server</code>.
            </p>
            <pre><code [textContent]="handlerExample"></code></pre>
            <p>
              Personal todos belong to the validated user's ID. Both admin endpoints call
              <code>getUser_express(req, res)</code> and check <code>user.isAdmin</code> before
              listing everyone's todos or deleting an item. The UI's
              <code>canSeeAdminNavigation</code> flag controls navigation; the API independently
              enforces the <code>admin</code> role on every request.
            </p>
          </li>
          <li>
            <h3>Resume after inactivity logout</h3>
            <p>
              The root app component mounts <code>AutoLogoutWarningOverlay</code> on every page. The
              overlay calls <code>injectAutoLogout()</code> to show a warning 30 seconds before
              logout. Its <code>returnToUrl</code> callback points to the public
              <a [href]="sourceUrl + '/src/app/pages/inactivity-logout.ts'"
                >inactivity logout page</a
              >, saving the previous URL in <code>return_url</code> with
              <code>encodeURIComponent</code>.
            </p>
            <p>
              This page stays visible while logged out. Its “Resume to where I was” link returns to
              the saved URL; the shared guard starts sign-in when that destination requires
              authentication. The header stays in the root app component, so it is also available on
              public pages.
            </p>
          </li>
        </ol>
      </section>
      <footer class="guide-links">
        <a href="https://docs.oidc-spa.dev/">oidc-spa documentation ↗</a>
        <a href="https://github.com/keycloakify/oidc-spa/tree/main/examples/angular"
          >Browse the example source ↗</a
        >
      </footer>
    </article>
  `,
})
export class Home {
  readonly sourceUrl = 'https://github.com/keycloakify/oidc-spa/blob/main/examples/angular';
  readonly configurationExample = `export const { provideOidc, injectOidc } = oidcSpa
  .withUser(createUser)
  .withRuntimeConfigs({
    mode: 'real',
    issuerUri: 'https://auth.example.com',
    clientId: 'my-app',
  })
  .createUtils();`;
  readonly interceptorExample = `createOidcInterceptor({
  shouldInjectAccessToken: (req) => req.url.startsWith('/api/todos'),
});`;
  readonly handlerExample = `api.get('/', async (req, res) => {
  const user = await getUser_express(req, res);
  res.json(await getTodosStore().readTodos({ userId: user.id }));
});`;
}
