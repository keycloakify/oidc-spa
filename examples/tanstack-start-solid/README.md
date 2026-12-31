# TanStack Start (Solid) + oidc-spa

This is the [TanStack Start example](https://github.com/keycloakify/oidc-spa/blob/main/examples/tanstack-start/README.md),
built with Solid instead of React. It uses the `oidc-spa/tanstack-start-solid` adapter and has no
React Server Components page.

The Solid API follows one rule: what can change over time is an accessor, everything else is a
plain value.

-   `useOidcState()` is what you branch on: `isOidcReady()`, `isUserLoggedIn()` and
    `initializationError()`.
-   `useOidc({ assert: "user logged in" })` gives access to the session. The assertion is
    mandatory, so call it in a component that is only rendered once the state is known. It returns
    plain values, except `user()` which is an accessor.
-   `useAutoLogout()` returns `shouldDisplayWarning()` and `secondsLeftBeforeAutoLogout()`.

This example uses TanStack Start's default server rendering and Nitro deployment setup.
Public pages render on each request. Protected pages render in the browser after their login
check. API routes and server functions run in the same application.

For a static prerendered frontend served by a CDN, see the
[prerendered example](https://github.com/keycloakify/oidc-spa/blob/main/examples/tanstack-start-prerendered/README.md).

## Run locally

```sh
npm install
npm run dev
```

Open <http://app.localhost:3000/>. In your identity provider's administration console, register
**`http://app.localhost:3000/` as the redirect URI**. The application's home is the only redirect
URI; no callback route needs to be created. If the app is deployed under `/dashboard/`, register
its full home URL, such as `https://your-app.example/dashboard/`.

Choose `OIDC_PROVIDER` and its corresponding settings in `.env`. The example supports Keycloak,
Auth0, Microsoft Entra ID, and mock mode. Set `OIDC_PROVIDER=mock` to try it without an identity
provider; the mock user is an admin. The `app.localhost` development hostname is needed for
Auth0; other providers can also use `localhost` if their registered redirect URI matches.

## Integration

-   `vite.config.ts` adds `oidcSpa()` alongside the standard `nitro()`, `tanstackStart()`, and Solid
    plugins. There is no custom server entry or deployment routing.
-   `src/oidc.ts` defines the client and server user models, runtime provider configuration,
    hooks, login guard, and token validation middleware.
-   `src/routes/__root.tsx` contains the document and shared UI: header, page outlet, and inactivity
    warning overlay.
-   `src/routes/_authenticated/route.tsx` protects the account and todo pages with
    `beforeLoad: enforceLogin`. The layout is pathless: `_authenticated` does not appear in URLs.
-   `/todo-list-server-function` uses Start server functions with `oidcFnMiddleware`.
-   `/todo-list-api` calls the `/api/todos` resource route through `fetchWithAuth`;
    `oidcRequestMiddleware` validates its access tokens.
-   `/todo-list-admin` checks admin permissions on the server. `/account` displays the user profile
    and Keycloak account actions. `/inactivity-logout` is public and links back to the previous page.

Both todo implementations share the same per-user store. Browser login state is not authorization
for the backend: the middleware validates each request's access token independently.

When registering your own backend API with your provider, configure its audience and required
scopes, allow this application's public client to request them, and update `src/oidc.ts` to match.
Configure the provider's claims or roles for the server user model, including the `admin` role
used by this example. The included configurations demonstrate offline JWT validation and token
introspection; `Keycloak2` uses introspection.

Hosting the app on the same site as the authorization server avoids redirects and flashes during
session restoration. Microsoft Entra ID is an exception because its authorization endpoint has
a fixed domain.

## Build and deploy

```sh
npm run build
npm run preview
```

The build command is `vite build && tsc --noEmit`. Locally, Nitro produces its standard Node
server output in `.output`; you can run it directly with `node .output/server/index.mjs`.

For Vercel, deploy this example's directory as the project root.
`vercel.json` matches the official CLI scaffold and selects the `tanstack-start` framework.
Vercel and Nitro detect the deployment environment automatically; no custom build command,
rewrites, or `NITRO_PRESET` setting is needed. To inspect a Vercel build locally:

```sh
NITRO_PRESET=vercel npm run build
```

Set the provider environment variables in the deployment environment. Do not prefix secrets with
`VITE_`. Configure `KV_REST_API_URL` and `KV_REST_API_TOKEN` for persistent todos on Vercel;
the filesystem fallback is intended for local development or a Node host with persistent storage.

The framework setup follows the [official TanStack Start CLI](https://tanstack.com/start/latest/docs/framework/solid/getting-started)
and [Vercel deployment guide](https://tanstack.com/start/latest/docs/framework/solid/guide/hosting#vercel--official-partner).

Admin listing and deletion use the native REST routes at `/api/todos/all` and
`DELETE /api/todos/:userId/:todoId`. Both require the admin role on the server;
the admin page calls them through `fetchWithAuth()`.
