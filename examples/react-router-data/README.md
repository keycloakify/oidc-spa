# oidc-spa + React Router · Data mode

A minimal Vite SPA with React Router data mode, an Express REST API, and tRPC.
Both APIs share authentication and todo storage.

## Run locally

Use Node.js 22.22 or newer. From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**. Vite serves the SPA and proxies `/api` to Express
on port 3001. Both processes run with one development command.

In the included `.env`, choose `VITE_OIDC_PROVIDER`: `Keycloak`, `Keycloak2`
(introspection), `Auth0`, `EntraID`, or `mock`. Mock mode starts with a signed-in
admin without an identity provider.

Vite embeds `VITE_*` settings into the frontend. Restart development after changing
them; rebuild for production. `server/oidc.ts` reads its settings from `process.env`.
Local development, the Node production server, and the Vercel function load `.env`.
Existing environment variables take precedence over the file. Introspection secrets
and KV credentials have no `VITE_` prefix and stay on the server.

## Pages and integration

-   `/`: public introduction and integration guide.
-   `/todo-list-trpc`: personal todos using tRPC.
-   `/todo-list-api`: the same todos using fetch and Express handlers.
-   `/todo-list-admin`: todos grouped by user ID, with admin-only listing and deletion through Express.
-   `/account`: profile information and Keycloak account actions.
-   `/inactivity-logout`: public message with a link to resume the previous page.

`vite.config.ts` registers oidc-spa's Vite plugin. Early initialization runs before
application code, enables browser runtime protection and DPoP, and can skip loading
application code in the auth-response iframe. `src/main.tsx` mounts `RouterProvider`.
Public pages render while OIDC initializes; the header waits for `isOidcReady` before
showing authentication controls.

`src/oidc.ts` uses `oidc-spa/react`, maps token claims to `User_client`, and
configures the browser client.

`src/router.tsx` groups protected pages under a pathless route with
`middleware: [enforceLogin]`. This ensures the user is signed in before child loaders
and actions run. A parent loader cannot guarantee this ordering because loaders run in parallel.
The route adds no layout. The root `src/Layout.tsx` mounts `AutoLogoutWarningOverlay`
so it can display warnings on every page. Home and inactivity logout remain public.

Routes use lazy modules with `loader`, `action`, and `Component` exports. Loaders
fetch data through tRPC or `fetchWithAuth()`. Actions call the APIs in response to
React Router `Form` submissions, then React Router revalidates the loader data.
Both loaders and actions execute in the browser. Express and tRPC host the backend.
The admin route has a small boundary that renders an explicit missing-role message.

`AutoLogoutWarningOverlay` calls `useAutoLogout()` to show a warning 30 seconds before
logout. At logout, its `returnToUrl` callback saves the current URL in the
`return_url` query parameter of `/inactivity-logout`. The resume link returns to
that URL, where the protected route handles sign-in again.

`server/oidc.ts` independently configures access-token validation and exposes
`getUser_express(req, res)` or `getUser_trpc(req)`. Both the REST handlers in `server/handlers/todos-express.ts` and tRPC procedures in
`server/handlers/todos-trpc.ts` authenticate requests. Express admin handlers additionally enforce the
admin role. `src/pages/TodoListTrpc.tsx` attaches tokens through the tRPC client's header callback;
the REST page uses `fetchWithAuth()` exported from `src/oidc.ts`. oidc-spa handles
DPoP without changing either request implementation.

The tRPC context carries the original Web `Request`. Each procedure calls the appropriate transport-specific auth helper where
it needs authentication. Batched procedures share that request, allowing oidc-spa to
reuse validation of the request's DPoP proof.

`server/data/todos` is copied from the TanStack Start example. It uses local JSON
files or Upstash Redis when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are configured.
The REST page types its response as `TodoItem[]`; tRPC infers types from the server
router. The UI renders entirely in the browser. If you already have a backend, keep
the SPA and replace the example API calls with requests to that backend.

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
