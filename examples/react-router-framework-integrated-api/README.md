# React Router Framework: integrated API

Start with the [reference Framework example](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework/README.md) for installation,
identity-provider setup, authentication, and the todo app. This example changes the backend
integration: React Router hosts the API and runtime server loaders/actions in the same project.
Dependency versions shared by the examples are identical.

The registered redirect URI remains the application's **home URL**, for example
`http://app.localhost:3000/`, or `https://mycompany.com/dashboard/` with basename `/dashboard/`.
From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**.

## Differences from the reference

-   `react-router.config.ts` sets `ssr: "unstable_api-only"` and leaves prerendering disabled.
    React Router builds a static `index.html` shell while retaining a runtime backend. There is
    no production document rendering on each page request.
-   There is no separate Express server. `app/.server/` contains token validation, the shared
    todo store, and tRPC procedures. The resource routes under `app/routes/api/` expose REST
    and tRPC through React Router. These routes export loaders/actions without a UI component.
-   `/todo-list-server-loader` uses a server `loader`, server `action`, and React Router `Form`.
    The server validates the bearer token before reading or updating data. `/todo-list-api`
    uses `clientLoader` and `fetchWithAuth()` against the JSON resource route; `/todo-list-trpc`
    uses `clientLoader` and the typed tRPC client. All three share the same todo store.
-   `app/entry.client.tsx` passes a custom `unstable_fetch` implementation to `HydratedRouter`.
    It waits for `getOidc()` and attaches the current access token to native loader/action
    requests. The reference needs no custom entry because it only calls its own API clients.
-   `api/index.js` is the Vercel adapter for the generated Framework server build. The Vercel
    rules send `/api/*`, `.data`, and lazy route-discovery requests to that function; assets
    and the `index.html` frontend remain static.

The protected layout still uses `clientMiddleware` and `enforceLogin(args)`. Backend checks
are independent of that client guard. Configure API token validation in `app/.server/oidc.ts`
instead of `server/oidc.ts`. On Vercel, configure those runtime environment variables as well
as the public build-time variables, and use Redis for persistent todos.

## Build and deployment

```sh
npm run typecheck
npm run build
npm start
```

`npm start` uses `react-router-serve` to serve the frontend files and the generated
React Router backend on port 3000. On Vercel, choose this example's directory as the project root. Deployment routing is
owned by `vercel.json`; adapt it when changing API paths, assets, the basename or route discovery.
See [api/README.md](api/README.md). Other adapters need equivalent request dispatch.

## Compatibility and limitations

This variant requires **React Router 8.5 or newer** and currently pins 8.5.3. Both
`ssr: "unstable_api-only"` and `HydratedRouter`'s `unstable_fetch` are experimental APIs:
upstream can change them in minor or patch releases. Ordinary `ssr: true` and RSC Framework
mode are not supported by this oidc-spa integration.

The oidc-spa Vite plugin currently works around API-only resource-route dispatch and integrates
with React Router's generated document/bootstrap. It relies on framework implementation details,
so a newer framework version still needs compatibility testing. The generated production fallback
handler is Node-oriented. `vite preview` does not currently dispatch resource routes correctly;
use `npm start` to inspect the production backend. Native data prefetch hints cannot attach the
custom fetch's bearer header, so authenticated server-loader prefetching is not provided by that API.

## Combine with prerendering

Follow [the prerendered variant](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework-prerendered/README.md): select public
paths in `prerender`, use `redirectUriPath: "/openid-callback/"`, register that callback URL, and
serve `__spa-fallback.html` for it and other frontend misses. Keep this example's API-only mode,
custom client fetch, and backend rewrites. Selected public pages can render at build time while
protected server loaders/actions remain available at runtime.

The tRPC Fetch handler is defined in `app/routes/api/trpc.$.ts`; its
`Router` type is used by the client defined below the todo page. Native REST
routes implement personal todos and admin listing/deletion. Each handler calls
its auth helper, and admin handlers additionally check `user.isAdmin`.
