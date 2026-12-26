# Migrating from keycloak-js

If your React app already uses Keycloak, start with the import in [src/keycloak.ts](src/keycloak.ts).

```diff
- import Keycloak from "keycloak-js";
+ import { Keycloak } from "oidc-spa/keycloak-js";
```

You can keep your Keycloak instance, calls to `keycloak.init()`, route guards and API
client. This example adapts [React Router Declarative](../react-router-declarative/README.md)
to show the migration with one Express todo API.

## Install the adapter and the Vite plugin

This example needs a v11 build with `dpopConfig` and `keycloak.fetch()`. The published
`11.0.0-rc.24` predates those additions. To try them now, use the [local build](#try-it-locally).

Install a compatible version of `oidc-spa` in your existing app and remove
`keycloak-js` once nothing imports it.
In [vite.config.ts](vite.config.ts), add the plugin before the React plugin.

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { oidcSpa } from "oidc-spa/vite-plugin";

export default defineConfig({
    plugins: [
        oidcSpa({
            browserRuntimeFreeze: { enabled: true },
            tokenSubstitution: { enabled: true },
            DPoP: { enabled: true, mode: "auto" }
        }),
        react()
    ]
});
```

The plugin initializes oidc-spa before application modules run. This lets
[browser runtime freeze](https://docs.oidc-spa.dev/security-features/browser-runtime-freeze)
protect sensitive browser APIs before other scripts can replace them.
[Token substitution](https://docs.oidc-spa.dev/security-features/token-substitution)
keeps the usable token out of application code. You can still read claims through
`keycloak.tokenParsed`. The fetch interceptor replaces the placeholder with the
real token when sending a request to the trusted API.

## Keep the Keycloak API

[src/keycloak.ts](src/keycloak.ts) creates one instance and awaits initialization
before React Router mounts. With `check-sso`, Home stays public. The
[protected route](src/App.tsx) checks `keycloak.authenticated` before rendering
Todos or Account.

```ts
await keycloak.init({
    onLoad: "check-sso",
    dpopConfig: { mode: "auto" }
});
```

Both adapters support DPoP. To use it here, opt in on the instance as well as in
the plugin. Omitting `dpopConfig` disables DPoP for that instance. Pair `auto`
with `auto`, or `strict` with the plugin's `enforced` mode if the server must issue
DPoP-bound tokens.

Before each request, `updateToken(30)` renews the token if it has less than 30 seconds
left. The [todo page](src/pages/TodoList.tsx) uses this pattern for reading and adding todos.

```ts
await keycloak.updateToken(30);
const response = await keycloak.fetch("/api/todos", {
    headers: { Authorization: `Bearer ${keycloak.token}` }
});
```

For a DPoP-bound token the interceptor changes the authorization scheme and
adds a fresh proof. [server/oidc.ts](server/oidc.ts) uses `oidc-spa/server` to validate
the JWT, including its issuer and audience, and verify the proof when required.
The [Express handler](server/handlers/todos.ts) uses the verified `sub` to select
the user's todos.

Check the adapter types when migrating. This example uses the standard authorization
code flow with a configuration object. You can remove `silentCheckSsoRedirectUri`
and its dedicated HTML file. oidc-spa handles session restoration and synchronizes
login and logout across tabs without Keycloak's session status iframe.

## Try it locally

Use Node.js 22.22 or newer. From the root of the oidc-spa repository, build the
library and start this example against the local code.

```sh
yarn install
yarn start:keycloak-js
```

Open [the app](http://localhost:3000/). The included [.env](.env) points to a demo
realm. Vite proxies `/api` to the server on port 3001.

1. Choose **Login** and press Back at Keycloak. Then try the same from **Todos**.
   The oidc-spa-specific `doesCurrentHrefEnforceLogin` option is `false` on a public
   page and `true` in the guard, so Back skips the protected URL that would restart login.
2. Sign in, add a todo and open your avatar to see your account. Open Home in two
   tabs and log out in one to see the other follow.
3. Leave the app idle. The optional [warning overlay](src/components/AutoLogoutWarningOverlay.tsx)
   uses `keycloak.oidc` to show a countdown 30 seconds before automatic logout.
   Choose **Stay signed in** or let it expire and follow the link back to your last page.

## Use your own realm

Set the Keycloak URL, realm, public client ID and expected API audience in [.env](.env).
Restart Vite after edits and rebuild for production.

-   Register **`http://localhost:3000/`** as a valid redirect URI and
    **`http://localhost:3000`** as a web origin. Use the corresponding origin and
    root URL in production. oidc-spa remembers the requested page across redirects,
    so you can remove the wildcard once all callers use the exact callback.
-   Register the API as a separate client. Add an audience mapper to a default
    client scope of the SPA so its access tokens include the API client ID in
    `aud`. Set `KEYCLOAK_EXPECTED_ACCESS_TOKEN_AUDIENCE` to that ID.
-   Hosting the app and Keycloak on the same site allows silent session restoration
    in an iframe. Cross-site setups may require a full-page redirect.

For production, run `npm run build` and `npm start`, or follow the
[Vercel deployment notes](api/NOTE.md). See the [base example](../react-router-declarative/README.md)
for the shared hosting and storage setup.
