# Migrating from keycloak-js

Create `examples/keycloak-js` for teams maintaining an existing React application built around `keycloak-js`. The reader should recognize their own application and be able to see exactly what they would need to change.

Keycloakify already needs this adapter for its repackaged Account and Admin UIs. A runnable example gives us a way to exercise the same integration and show why someone might keep the Keycloak API while adopting oidc-spa's security and session management features. Present DPoP as a compatibility feature that both libraries support.

## 1. Start from a familiar application

-   [x] Look up real-world React integrations using `keycloak-js` before settling on the component structure. Check the [adapter implementation](src/keycloak-js/Keycloak.ts) and [types](src/keycloak-js/types.ts) against the upstream version the example targets.
-   [x] Copy [react-router-declarative](examples/react-router-declarative). Keep its visual style, minimal JSX, directory structure and naming wherever possible.
-   [x] Keep Home, Todos, Account and the public inactivity logout page. Use Keycloak only. Remove the provider switch, tRPC and admin page.
-   [x] Use the official Keycloak logo as the favicon.

## 2. Show the migration first

Lead the README and home page with the import change.

```diff
-import Keycloak from "keycloak-js";
+import { Keycloak } from "oidc-spa/keycloak-js";
```

-   [x] Show how to install `oidc-spa` and register `oidcSpa` from `oidc-spa/vite-plugin` in `vite.config.ts`. Explain why the plugin runs before application code.

```ts
oidcSpa({
    browserRuntimeFreeze: { enabled: true },
    tokenSubstitution: { enabled: true },
    DPoP: { enabled: true, mode: "auto" }
});
```

-   [x] Keep a single Keycloak instance in `src/keycloak.ts`. Initialize it once before mounting React. Highlight this file in the documentation's source explorer.

```ts
import { Keycloak } from "oidc-spa/keycloak-js";

export const keycloak = new Keycloak({
    url: import.meta.env.VITE_KEYCLOAK_URL,
    realm: import.meta.env.VITE_KEYCLOAK_REALM,
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID
});

await keycloak.init({
    onLoad: "check-sso",
    dpopConfig: { mode: "auto" }
});
```

-   [x] Explain that the instance opts into DPoP with `dpopConfig` and that the mode must match the plugin. Leave optional initialization settings at their defaults.
-   [x] Use a familiar `ProtectedRoute` component and read `keycloak.authenticated`, `keycloak.tokenParsed` and other Keycloak properties directly. Avoid introducing a custom user abstraction or recreating `useOidc()`.

## 3. Call one protected todo API

-   [x] Follow [step-up-authentication-mfa/server](examples/step-up-authentication-mfa/server) for the single Express handler at `/api/todos`. Use `oidc-spa/server` for token validation and keep each user's todos separate. Leave out the MFA-specific functionality.
-   [x] Show the familiar `await keycloak.updateToken(30)` followed by an `Authorization` header containing `Bearer ${keycloak.token}`. Send the request with `keycloak.fetch()`. The interceptor handles token substitution and DPoP. Avoid the nightly-only asynchronous `keycloak.getToken()`.

## 4. Show optional oidc-spa enhancements

-   [x] Pass `doesCurrentHrefEnforceLogin: true` when a protected route requires login and `false` when the user clicks Login on a public page. Comment at the call sites that this oidc-spa-specific option lets users back out of login without getting redirected straight back to Keycloak.
-   [x] Mount `AutoLogoutWarningOverlay` in the root layout. When `keycloak.oidc.isUserLoggedIn`, use `keycloak.oidc.setAutoLogoutParams()` and `subscribeToAutoLogoutState()`. Unsubscribe on unmount.
-   [x] Show the countdown 30 seconds before automatic logout. Read `location.href` at logout time and preserve it in the inactivity page's `return_url` so users can resume where they left off.

## 5. Keep the migration guide focused

-   [x] Point to [react-router-declarative](examples/react-router-declarative) for general setup. Show the exact valid redirect URI for this example and explain how to remove the wildcard in Keycloak.
-   [x] Explain [browser runtime freeze](https://docs.oidc-spa.dev/security-features/browser-runtime-freeze), [token substitution](https://docs.oidc-spa.dev/security-features/token-substitution), token renewal, cross-tab session synchronization, Back navigation and the inactivity warning. Distinguish built-in behavior from the optional changes in section 4.
-   [x] Mention compatibility limits that affect the migration. Check the [older migration guide](https://docs.oidc-spa.dev/resources/migrating-from-keycloak-js) against the current code before reusing its advice.
-   [x] Follow the other examples' `package.json` description and highlight conventions. Suggested copy follows.

> Migrating from keycloak-js: Keep the familiar Keycloak API while adopting oidc-spa's security and session management features. This React Router example uses `oidc-spa/keycloak-js` as a drop-in replacement to call an OAuth-protected Express todo API.

## 6. Verify the migration

-   [x] Type-check and build against the local library. Check that the documentation site parses the title, description and highlighted file.
-   [x] Test login from Home and a protected URL, Back from each login screen, account display, todo operations and logout across tabs.
-   [x] With all three plugin features enabled, verify that `tokenParsed` remains usable, the API receives the expected DPoP proof, and requests still work after renewal.
-   [x] Test the warning, session extension, automatic logout and return to the last visited URL.

## Progress notes

-   The scaffold, [official favicon](https://www.keycloak.org/resources/favicon.svg), Vite options and single Express API are in place. The React structure follows [Keycloak's guidance on initialization](https://github.com/keycloak/keycloak-js/blob/main/docs/guides/securing-apps/javascript-adapter.adoc), a [React integration](https://skycloak.io/blog/secure-react-api-access-using-keycloak-oidc-pkce/) and [a route guard example](https://stackoverflow.com/questions/51082435/keycloak-secure-only-specific-routes-client-side/62006246). Checked the local upstream declarations against the oidc-spa adapter.
-   `yarn typecheck` and `yarn build` passed against local oidc-spa 11.0.0-rc.24. The site's `parseExampleDescription` returned order 16 and `src/keycloak.ts`. Unauthenticated GET /api/todos returned 401.
-   Chrome against the real demo realm showed the Keycloak login page from both Login and Todos. Both sent exactly `http://app.localhost:3000/` and Back returned to Home. No credentials were used.
-   A local OIDC test provider and Chrome exercised real token renewal, Keycloak profile claims and DPoP-bound requests against the real Express API (GET 200, POST 201, GET 200). Cross-tab logout passed with both tabs on Home. Production builds on `app.localhost:3000` exposed a separate hostname/port comparison in `src/tools/isHostnameAuthorized.ts`. Using `localhost:3000` in this Keycloak-only example avoids that issue. No changes to the library.
-   Repeated both real login and Back checks on `http://localhost:3000/`. The demo realm accepts that exact redirect. The example uses the default localhost host like the Keycloak-only MFA example. Login completion and signed-in UI flows used the local provider only.
-   Chrome with the local provider showed the warning at 30 seconds. Stay signed in reset the countdown, the session renewed, idle logout landed on `/inactivity-logout`, and Resume returned to `/account` after login.
-   Final checks passed for Prettier, type-checking, the production build and the website's `readExampleMetadata` and favicon selection. Verified the dev proxy with signed DPoP requests and repeated the demo realm Back checks with Vite dev.
-   Run `yarn start:keycloak-js` from the repository root. The published `next` tag resolved to rc.24 without the new adapter API. After a compatible release, remove the temporary version note in the example README and verify a standalone install. No publication or deployment was performed.
