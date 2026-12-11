# Vue adapter example

A todo application built with Vue and Vue Router.
It uses `oidc-spa/vue` for authentication, reactive user state, initialization, and
route protection.

## Run locally

Use Node.js 22.22 or newer. From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**. The development command starts Vite and Express;
Vite proxies `/api` to port 3001.

Set `VITE_OIDC_PROVIDER=mock` in `.env` to explore as a signed-in admin without an
external identity provider. Logout and login reload the app with the mock login
state in the URL. Both API implementations use mock validation in this mode.

To use a real provider, choose `Keycloak`, `Keycloak2` (introspection), `Auth0`, or
`EntraID` and replace its placeholder settings in `.env`. Register
`http://app.localhost:3000/openid-callback/` as the redirect URI and allow the app's origin at your
provider. Restart development or rebuild after configuration changes. The browser
and API must use matching provider settings. `VITE_*` values are public and embedded
in the frontend; introspection secrets and KV credentials stay on the server.
Local development, the Node production server, and the Vercel function load `.env`.
Existing environment variables take precedence over the file.

## Pages

-   `/`: public introduction and integration guide.
-   `/todo-list-trpc`: personal todos using tRPC.
-   `/todo-list-api`: the same todos using fetch and Express handlers.
-   `/todo-list-admin`: todos grouped by user ID, with admin-only deletion.
-   `/account`: profile information and Keycloak account actions.
-   `/authentication-error`: public authentication failure screen.
-   `/inactivity-logout`: public message and a link to resume the previous page.

## The Vue adapter

`src/oidc.ts` defines the application user and runtime configuration through
`oidcSpa.withUser(...).withRuntimeConfigs(...).createUtils()`, matching the React
adapter's builder. It exports `useOidc`, `getOidc`, and `enforceLogin`.

-   `App.vue` mounts the header and router view immediately. Public pages render while
    OIDC initializes; the header waits for `isOidcReady` before showing authentication
    controls. Public pages remain available on initialization failure.
-   `useOidc()` exposes reactive authentication state, including `isOidcReady` and
    `initializationError`. Use `useOidc({ assert: "user logged in" })` in protected
    components for narrowed types.
-   Fields destructured from `useOidc()` are computed refs. Destructure them at the
    top level of `<script setup>` for automatic template unwrapping; in TypeScript,
    read `.value`. The header uses `isUserLoggedIn && user?.canSeeAdminNavigation`
    for admin navigation. After checking readiness, it mounts separate logged-in
    and logged-out button components using the corresponding assertions.
-   `getOidc()` provides the asynchronous core API outside components. It can also be
    called from `createUser()` to fetch an access token while the user is being built.
-   `enforceLogin(to)` is called by the global navigation guard for routes with
    `meta.requiresAuth`. It accepts the destination route directly. Initialization failures throw
    `OidcInitializationError`; the guard catches that type and redirects to the public
    `/authentication-error` page, which reads `initializationError` through `useOidc()`.
    Unexpected errors propagate to Vue Router's error handling.
-   `fetchWithAuth()` attaches a current access token to REST requests.
    `src/pages/authenticated/TodoListTrpc.vue` obtains tokens through the same `getOidc()` for its header callback.

`src/pages/authenticated/` contains the protected pages. This folder is an
organizational convention; the route metadata and guard in `src/router.ts` enforce
authentication. The protected route group adds no layout. `src/App.vue` mounts
`AutoLogoutWarningOverlay` so it can display warnings on every page.
Home, authentication errors, and inactivity logout remain public, and the folder adds no URL segment.

`TodoListApi.vue` and `TodoListTrpc.vue` each contain their own loading and submission
code, so you can read either integration independently. The REST page types its JSON
response as `TodoItem[]`; the tRPC pages use the server router's inferred output types
directly from the router type used by the page-local client. Each page loads its data on mount and reloads after a mutation.

Automatic logout preserves the current URL for the public inactivity page; its resume
link accepts only same-origin destinations.

## Backend and storage

`server/` follows the TanStack Router example. Express and tRPC share
their token validator, user mapping, and todo storage. Each operation validates authentication; Express admin
handlers also enforce authorization on the server. Browser runtime protection
and DPoP are enabled by the oidc-spa Vite plugin.

Todos are stored in local `todos_*.json` files, or in Upstash Redis when
`KV_REST_API_URL` and `KV_REST_API_TOKEN` are configured. There is no SSR. If you
already have a backend, replace these example API calls with your own.

## Server organization

Each handler exposes `fetch(request)`, returning a standard Web `Response`:

-   `server/handlers/todos-express.ts` handles `/api/express/*` with Express, using
    `toFetchHandler` from `srvx/node` to expose a Fetch handler.
-   `server/handlers/todos-trpc.ts` handles `/api/trpc/*` with tRPC's Fetch adapter.
-   `server/handlers/serve-client.ts` uses `staticMiddleware` from `srvx/static` to
    serve `dist/client`, with the cache policy and SPA fallback for self hosting.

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

`build:client` builds the SPA into `dist/client`. `build:server` bundles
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
| `/assets/*`, GET/HEAD                       | File from `dist/client/assets`               | `public, max-age=31536000, immutable` |
| Other existing static files, GET/HEAD       | File from `dist/client`                      | `no-cache`                            |
| Unmatched page paths, GET/HEAD              | `dist/client/index.html`                     | `no-cache`                            |

Vite gives generated assets content hashes, so changed files get new URLs and can
be cached for a year. `no-cache` allows storage but requires revalidation before reuse.
Missing assets return 404 rather than the SPA HTML.

On a VM or in a container, run `npm start` as a persistent Node process and put a
reverse proxy in front of port 3000. Alternatively, serve `dist/client` through a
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

`outputDirectory: "dist/client"` publishes the static frontend. The source file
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
