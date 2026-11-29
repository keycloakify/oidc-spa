# oidc-spa + React Router Framework

The reference Framework-mode example: `ssr: false`, no prerendering, and a separate Express
REST API and tRPC backend. The browser handles authentication and page rendering. This is the
same architecture as [React Router Data mode](../react-router-data/README.md), using Framework
route modules, generated route types, and `clientLoader` / `clientAction` instead.

Other Framework examples build on this one:

-   [Integrated API](../react-router-framework-integrated-api/README.md): experimental API-only
    mode with server loaders/actions and resource routes.
-   [Prerendered frontend](../react-router-framework-prerendered/README.md): prerender public pages
    and serve the frontend through a CDN, with a dedicated OIDC callback URL.

## Run locally

Use Node.js 22.22 or newer. In this directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**. Register **http://app.localhost:3000/** as the redirect URI
in your identity provider. In production, register the application's home URL, including its
base path: for example `https://mycompany.com/dashboard/` when React Router's `basename` is
`"/dashboard/"`. This reference setup does not require a callback route.

From the repository root, `npm run start-react-router-framework-example` builds and installs
the current local SDK before starting the example. The [TanStack Start demo](https://tanstack-start.oidc-spa.dev/) shows the same IAM
providers and todo application in another supported framework.

The development command runs React Router on port 3000 and Express on port 3001. Vite proxies
`/api` to Express, preserving the browser-facing host for DPoP validation. Stopping the command
stops both processes. `server/` is independent of Framework mode: an existing backend can replace it.

## Identity provider and API configuration

Choose `VITE_OIDC_PROVIDER` in the tracked `.env`: `Keycloak`, `Keycloak2` (introspection),
`Auth0`, `EntraID`, or `mock`. Mock mode starts with a signed-in admin without contacting an IAM.
Vite embeds public `VITE_*` values at build time; restart development or rebuild after changing them.
The backend reads its configuration from `process.env`. Development, the Node server, and the
Vercel function load `.env` without overriding configured environment variables. Secrets and
KV credentials have no `VITE_` prefix and stay on the server.

For your own IAM, register the backend API and allow the browser client to request its scopes.
Configure client scopes/audience in `app/oidc.ts` and matching access-token validation in
`server/oidc.ts`. The sample supports offline JWT validation and introspection. Hosting the
app on the same site as the authorization server helps session restoration avoid redirects
and flashes; Microsoft Entra ID is an exception because its authorization endpoint is fixed.
The `app.localhost` development hostname is used for Auth0 and can otherwise be removed.

## Pages and authentication

-   `/`: public introduction and setup guide.
-   `/todo-list-api`: personal todos through `fetchWithAuth()` and the Express REST API.
-   `/todo-list-trpc`: the same todos through the typed tRPC client.
-   `/todo-list-admin`: admin-only listing and deletion across users.
-   `/account`: profile and identity-provider account actions.
-   `/inactivity-logout`: public message with a link to resume the previous page.

`app/routes.ts` uses the official `@react-router/fs-routes` conventions. Protected route modules
live in `_auth/`, wrapped by its pathless layout. That layout's `clientMiddleware` calls
`enforceLogin(args)` before child client loaders/actions. Server authorization remains mandatory:
the Express handlers and tRPC procedures validate access tokens and enforce roles independently.

`app/oidc.ts` defines the client user and provider settings using `oidc-spa/react`.
`app/trpc.ts` adds tokens to tRPC requests; `fetchWithAuth()` does the same for REST requests.
The Vite plugin runs early initialization before application code and installs browser runtime
protection and DPoP. Framework's default client entry is sufficient; no custom router fetch is needed.
Public UI handles `isOidcReady` while authentication initializes. The root `HydrateFallback`
is empty, and the root app mounts `AutoLogoutWarningOverlay`.

The todo route modules export **client** loaders and actions. These execute in the browser,
call the independent API, and use React Router's forms and revalidation. There are no server
route loaders/actions or Framework resource routes in this example. React Router renders the
initial root shell during the build even with `ssr: false`; there is no per-request UI rendering.

The backend shares one todo store between REST and tRPC. Local development uses JSON files;
set `KV_REST_API_URL` and `KV_REST_API_TOKEN` to use Upstash Redis. Use Redis on Vercel for
persistent data. The backend implementation is the same as in the Data-mode example.

## Build and host

```sh
npm run typecheck
npm run build
npm start
```

`build:client` produces `build/client`, containing the frontend shell and assets.
`build:server` bundles the independent Express server into `dist/server/index.mjs`.
`npm start` runs Express on port 3000 and serves both the API and static frontend; `PORT`
overrides that port. `API_PORT` overrides the development API port (update the Vite proxy too).
The production Node deployment needs its npm dependencies and environment variables.

You can instead serve `build/client` from any static host/CDN and proxy `/api/*` to the backend.
Serve existing files first, route API requests to Express, and use `index.html` for frontend
paths without a file. Hashed `/assets/*` files have an immutable one-year browser cache;
HTML uses `no-cache`, API responses use `no-store`, and missing assets return 404.
The `/api` and `/assets` namespaces are this example's choices: update the server and host rules
if you change them. Forward API requests internally, preserving their path, method, body,
host and protocol for token/DPoP validation.

## Vercel

Select `examples/react-router-framework` as the project root and use the included `vercel.json`.
Vercel publishes `build/client`; `api/index-vercel.ts` adapts the shared Express app to a Node
function, and the rewrites send `/api/*` to it. The remaining frontend paths use `index.html`.
The function loads the packaged demo `.env`; Vercel variables take precedence.
Set the deployed redirect URI and provider settings before building, and configure Redis for
persistent todos. Public and backend provider settings must agree.

Only the Vercel function entry lives in `api/`; shared backend code stays in `server/`.
See [api/NOTE.md](api/NOTE.md) for the adapter details. No Framework runtime server is deployed.
