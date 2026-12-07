# oidc-spa + React Router Framework

The reference Framework-mode example: `ssr: false`, no prerendering, and a separate Express
REST API and tRPC backend. The browser handles authentication and page rendering. This is the
same architecture as [React Router Data mode](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-data/README.md), using Framework
route modules, generated route types, and `clientLoader` / `clientAction` instead.

Other Framework examples build on this one:

-   [Integrated API](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework-integrated-api/README.md): experimental API-only
    mode with server loaders/actions and resource routes.
-   [Prerendered frontend](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework-prerendered/README.md): prerender public pages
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
`app/routes/_auth/todo-list-trpc.tsx` adds tokens to tRPC requests; `fetchWithAuth()` does the same for REST requests.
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

## Server organization

Each handler exposes `fetch(request)`, returning a standard Web `Response`:

-   `server/handlers/todos-express.ts` handles `/api/express/*` with Express, using
    `toFetchHandler` from `srvx/node` to expose a Fetch handler.
-   `server/handlers/todos-trpc.ts` handles `/api/trpc/*` with tRPC's Fetch adapter.
-   `server/handlers/serve-client.ts` uses `staticMiddleware` from `srvx/static` to
    serve `build/client`, with the cache policy and SPA fallback for self hosting.

`server/handlers/index.ts` dispatches requests to the matching API handler.
When `doServeClient` is enabled, unmatched requests go to `serve-client`; otherwise
they return 404.

`server/index.ts` loads `.env` and starts the shared Fetch handler with `serve`
from `srvx`. With `--api-only` it listens on port 3001 and leaves frontend serving to Vite.
Otherwise it serves the API and built frontend on port 3000.

`api/index-vercel.ts` exports a `{ fetch }` object using the same API handlers with
`doServeClient: false`. Vercel manages incoming requests and serves the frontend
from its static CDN. This entry point does not start the standalone Node server.

`server/data/todos` stores todos in local JSON files, or in Upstash Redis when
`KV_REST_API_URL` and `KV_REST_API_TOKEN` are configured. The REST page types responses
as `TodoItem[]`; tRPC infers types from its server router.

There is no SSR or TanStack Start server runtime. If you already have a backend,
keep the SPA and replace the example API calls with requests to that backend.

## Build and run

```sh
npm run typecheck
npm run build
npm start
```

`build:client` builds the SPA into `build/client`. `build:server` bundles
`server/index.ts` into `dist/server/index.mjs`. The server build leaves npm
dependencies external, so self hosting also needs the production dependencies
from `package.json` and the configured environment variables.

The standalone server's routing and browser cache policy are:

| Request                                     | Response                                     | Cache-Control                         |
| ------------------------------------------- | -------------------------------------------- | ------------------------------------- |
| `GET/POST /api/express/todos`               | Personal todo list and creation              | `no-store`                            |
| `GET /api/express/todos/all`                | All users' todos, admin only                 | `no-store`                            |
| `DELETE /api/express/todos/:userId/:todoId` | Delete a todo, admin only                    | `no-store`                            |
| `/api/trpc/*`                               | tRPC `todos.list` and `todos.add` procedures | `no-store`                            |
| `/assets/*`, GET/HEAD                       | File from `build/client/assets`              | `public, max-age=31536000, immutable` |
| Other existing static files, GET/HEAD       | File from `build/client`                     | `no-cache`                            |
| Unmatched page paths, GET/HEAD              | `build/client/index.html`                    | `no-cache`                            |

Vite gives generated assets content hashes, so changed files get new URLs and can
be cached for a year. `no-cache` allows storage but requires revalidation before reuse.
Missing assets return 404 rather than the SPA HTML.

On a VM or in a container, run `npm start` as a persistent Node process and put a
reverse proxy in front of port 3000. Alternatively, serve `build/client` through a
web server/CDN and proxy `/api/*` to Node. Preserve the request method, body, original
path, host, and protocol so token validation sees the browser-facing request URL.
The Express bridge uses request headers to reconstruct the public origin for DPoP.
Vercel supplies the [forwarded host and protocol headers](https://vercel.com/docs/headers/request-headers).
The ports are set in `server/index.ts`; update the Vite proxy if you change the API-only port.

## Deploy on Vercel

1. Set the project root to this example's directory.
2. The committed `.env` supplies demo provider defaults. Override variables in Vercel
   before building when needed, and register the deployed origin and redirect URL
   with your provider. Public settings are embedded at build time, so the frontend
   and backend must use matching provider settings.
3. Set `KV_REST_API_URL` and `KV_REST_API_TOKEN` for persistent todos. The deployed API
   cannot use local filesystem storage.
4. Deploy using `vercel.json`. Its build command typechecks the example and builds
   the frontend; Vercel compiles the API function separately.

`outputDirectory: "build/client"` publishes the static frontend. The source file
`api/index-vercel.ts` becomes the API function, exporting a standard Fetch handler.
Vercel does not run `npm start` or use `dist/server/index.mjs`.

The first rewrite sends `/api/*` to `/api/index-vercel`, preserving the original
request path for dispatching. The second serves `index.html` for page URLs,
excluding API and asset paths. Existing static files take precedence over rewrites.
The `headers` rules apply the cache policy above.

The function explicitly loads `.env` as demo defaults; `includeFiles` packages that
file with the function, outside the static output. Variables configured in Vercel
take precedence. Relative server imports include `.js` extensions and explicit
`/index.js` filenames for Node's ESM loader.

See the [API deployment notes](api/NOTE.md), Vercel's
[Vite deployment guide](https://vercel.com/docs/frameworks/frontend/vite), and
[function reference](https://vercel.com/docs/functions/runtimes/node-js).
