# Using oidc-spa as a standalone library

This is a smaller version of the [React Router Declarative example](../react-router-declarative/README.md).
It uses [`oidc-spa/client`](src/oidc.tsx) directly. Vite builds the app and React displays it,
but neither is required by the client. The app has protected todo and account pages and an Express API.

## Run locally

Use Node.js 22.22 or newer.

```sh
npm install
npm run dev
```

Open [localhost:3000](http://localhost:3000) and select **Todos**. The supplied
[`.env`](.env) uses the demo Keycloak realm. Vite proxies `/api` to Express on port 3001.
Once signed in, select your avatar to open the [account page](src/pages/Account.tsx).

For local development without an identity provider, set `VITE_OIDC_MOCK=true` in `.env`
and restart both servers. Mock mode signs you in as a sample user and skips access token
validation on the backend. Keep it disabled in deployments.

## Two independent choices

You can use the framework-agnostic client with the oidc-spa Vite plugin. You can also use
the React adapter with a manual entry point. This example does both pieces by hand so you
can see where the build tool and UI framework come in.

### 1. Run early initialization before application code

[`index.html`](index.html) loads [`src/main.pre.ts`](src/main.pre.ts). It calls
`oidcEarlyInit()` with the app's base path, browser runtime freeze, token substitution and DPoP in auto mode.
Only then does it load the application.

```ts
if (shouldLoadApp) {
    import("./main");
}
```

Keep the import dynamic. A static import would evaluate application modules before the call
to `oidcEarlyInit()`. A hidden iframe handling a silent authorization response can skip the
application altogether.

With another bundler, make this module your entry point and supply the public base path
in place of `import.meta.env.BASE_URL`. With Vite, you can instead use the
[oidc-spa plugin](../react-router-declarative/vite.config.ts) and point `index.html` at
`src/main.tsx` directly. The client configuration stays the same.

### 2. Resolve the session once

[`src/main.tsx`](src/main.tsx) awaits `initOidc()` before rendering. In
[`src/oidc.tsx`](src/oidc.tsx), that function awaits `getOidc()` and, when signed in,
`oidc.getUser()`. This makes the initial profile available on the first render.
The trade-off is that even the public home page waits for initialization.

Login and logout reload the page. For the lifetime of the current document,
`getOidcSync().isUserLoggedIn` is constant. The user's profile can still change after
token renewal, so we keep a current snapshot with `oidc.subscribeToUserChange()`.

### 3. Connect the client to the UI

[`src/oidc.tsx`](src/oidc.tsx) contains the two helpers we wrote for React.

-   `useUser()` uses `useSyncExternalStore` to read the profile and re-render when it changes.
-   `withLoginEnforced()` renders the protected outlet, starts login or displays an
    initialization error. [`App.tsx`](src/App.tsx) supplies the pending and error components.

React Router has already changed the browser URL when it renders the protected route.
We pass `doesCurrentHrefEnforceLogin: true` so pressing Back on the login page can return
to a public page. The Login button on the public home page passes `false`.

The [inactivity overlay](src/components/AutoLogoutWarningOverlay.tsx) subscribes to
the countdown and unsubscribes when it unmounts.

### 4. Call the protected API

[`fetchWithAuth`](src/oidc.tsx) calls `oidc.getAccessToken()` for each request.
Login state is stable, but tokens expire. [Express](server/handlers/todos.ts) uses
[`oidc-spa/server`](server/oidc.ts) to validate the token and identify whose todos to
read or update at `GET /api/todos` and `POST /api/todos`.

To use your own provider, register `http://localhost:3000/` as the redirect URI and
set `VITE_OIDC_ISSUER_URI` and `VITE_OIDC_CLIENT_ID`. Configure the provider to include
your API's audience in access tokens and set `OIDC_EXPECTED_ACCESS_TOKEN_AUDIENCE` on
the server to match. Adjust the profile mapping in `withUser()` to your provider's claims.

## Production build

Run `npm run build` and `npm start` to serve the frontend and API on port 3000.
Vite embeds the public `VITE_*` settings at build time. Register the deployment's home URL
as a redirect URI. Todos use local JSON files by default. For a read-only filesystem,
configure `KV_REST_API_URL` and `KV_REST_API_TOKEN` on the server.
