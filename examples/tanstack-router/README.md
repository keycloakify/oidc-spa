# oidc-spa + TanStack Router

A minimal Vite SPA with TanStack Router, an Express REST API, and an alternative tRPC
API. Both APIs authenticate access tokens and share the same todo storage.

## Run locally

Use Node.js 22.22 or newer. From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**. Vite serves the SPA and proxies `/api` to the
Node server on port 3001. The development command starts both processes.

In `.env`, choose `VITE_OIDC_PROVIDER`: `Keycloak`, `Keycloak2` (introspection),
`Auth0`, `EntraID`, or `mock`. Mock mode starts with a signed-in admin without an
identity provider. The `app.localhost` hostname is needed for the Auth0 demo.

Vite embeds `VITE_*` settings into the frontend. Restart development after changing
them; rebuild for production. The backend reads its settings from `process.env`.
Both server entry points load `.env`, preserving existing environment variables.
Introspection secrets and KV credentials have no `VITE_` prefix and stay on the server.

## Pages and authentication

-   `/`: public introduction and integration guide.
-   `/todo-list-api`: personal todos using fetch and Express handlers.
-   `/todo-list-trpc`: the same todos using a typed tRPC client.
-   `/todo-list-admin`: todos grouped by user ID, with admin-only listing and deletion through Express.
-   `/account`: profile information and Keycloak account actions.
-   `/inactivity-logout`: public message with a link to resume the previous page.

`vite.config.ts` registers oidc-spa's Vite plugin. Authentication initializes before
application code, with browser runtime protection and DPoP enabled. Public pages
render while OIDC initializes; the header waits for `isOidcReady` before displaying
login or logout controls.

`src/oidc.ts` uses `oidc-spa/react` in client-only mode and maps token claims to
`User_client`. The pathless `src/routes/_authenticated/route.tsx` protects its
children with `beforeLoad: enforceLogin`. `src/routes/__root.tsx` mounts the inactivity
warning overlay alongside the page outlet.

The overlay calls `useAutoLogout()` to show a warning 30 seconds before logout.
At logout, its `returnToUrl` callback uses `router.buildLocation()` to save the
current URL in the inactivity page's `return_url` search parameter. Resuming the
previous protected page runs its login guard again.

`server/oidc.ts` defines the access-token claims schema, provider validation settings,
and `User_server` mapping. `getUser_express(req, res)` accepts Express request and
response objects and sends a JSON error response when authentication fails.
`getUser_trpc(request)` accepts a standard Web `Request` and rejects failed
authentication with a `TRPCError`.

The REST and admin pages call `fetchWithAuth()` from `src/oidc.ts` to attach an access
token. The tRPC client is defined below the component in `todo-list-trpc.tsx`; its
header callback attaches the token. oidc-spa handles DPoP transparently for both APIs.
The tRPC adapter keeps the original request in context, so batched procedures can
reuse validation of the same request's DPoP proof.

Personal operations use `user.id`. Admin operations additionally check `user.isAdmin`
on the server. Hiding the Admin link in the browser is only a navigation convenience.

## Server organization

Each handler exposes `fetch(request)`, returning a standard Web `Response`:

-   `server/handlers/todos-express.ts` handles `/api/express/*` with Express, using
    `toFetchHandler` from `srvx/node` to expose a Fetch handler.
-   `server/handlers/todos-trpc.ts` handles `/api/trpc/*` with tRPC's Fetch adapter.
-   `server/handlers/serve-client.ts` uses `staticMiddleware` from `srvx/static` to
    serve `dist/client`, with the cache policy and SPA fallback for self hosting.

`server/handlers/index.ts` dispatches requests to the matching API handler. Its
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
