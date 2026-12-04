# React Router Framework: prerendered frontend

**Register `https://your-app.example/openid-callback/` as the redirect URI in your identity
provider. Unlike the [reference example](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework/README.md), this variant
uses `/openid-callback/`, rather than the application's home URL.** For development, register
`http://app.localhost:3000/openid-callback/`.

Include the application's base path. With React Router's `basename: "/dashboard/"`, register
`https://mycompany.com/dashboard/openid-callback/`. Keep `redirectUriPath: "/openid-callback/"`;
it is relative to the application basename. Vite's `base` separately determines asset URLs.
No application callback route is needed.

See the [reference README](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework/README.md) for installation, identity-provider
and API configuration, and deployment. This README describes only prerendering differences.
The backend is still the independent Express/tRPC API, and shared dependencies have identical versions.
From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**.

## Differences from the reference

-   `react-router.config.ts` retains `ssr: false` and sets `prerender: ["/", "/inactivity-logout"]`.
    Public pages produce HTML at build time; protected pages render in the browser. When `/`
    is prerendered, React Router generates `__spa-fallback.html` for other frontend URLs.
-   `oidcSpa({ enableRoutingCookie: false, redirectUriPath: "/openid-callback/" })` explicitly
    selects a dedicated callback without server routing cookies. Every callback receives the
    same shell, and early initialization restores the return URL before loading application code.
-   The root's empty `HydrateFallback` keeps the fallback free of application UI. Prerendered
    pages keep their header and content; an extra pathless application layout is unnecessary.
-   Public pages must render correctly without browser APIs or visitor-specific request values.
    Keep those parts behind a client-ready boundary, with useful static fallback content.
    The inactivity page uses `useState` / `useEffect` for its `return_url` link so the build-time
    HTML and initial hydration agree, then updates the URL in the browser.
-   The example's Express host serves existing prerendered files first and uses
    `__spa-fallback.html` for other frontend URLs. The API remains separate from the framework.

Build and run with the same commands as the reference:

```sh
npm run typecheck
npm run build
npm start
```

Inspect `build/client/index.html`, `inactivity-logout/index.html`, and `__spa-fallback.html`.
Only public routes belong in the prerender list; do not prerender private user data.

## CDN routing: Vercel in this example

Select this example's directory as the Vercel project root. The included
`vercel.json` serves existing prerendered HTML and assets, sends `/api/*` to the Express function,
and falls back to `__spa-fallback.html` for other frontend requests. The `/api` and `/assets`
namespaces are example choices; update the rules if you change them.

Adding oidc-spa introduces one additional routing constraint: **GET and HEAD requests to
`/openid-callback/` must internally serve `/__spa-fallback.html`, preserving the browser URL
and its trailing slash.** The explicit callback rule runs before filesystem matching, while
normal frontend rewrites run after existing files. The plugin does not generate CDN rules.

This deployment can be adapted to another CDN or a reverse proxy such as Nginx: preserve the
callback path, route the API to its backend, serve existing files first, and use the generated
shell for frontend misses. For a deployment below `/dashboard/`, include that base in the IAM
registration and adapt the host's routing sources/destinations as well.

## Combine with the integrated API

Prerendering is independent of how the API is hosted. Apply these changes to
[the integrated-API example](https://github.com/keycloakify/oidc-spa/blob/main/examples/react-router-framework-integrated-api/README.md) while retaining
`ssr: "unstable_api-only"`, its custom `HydratedRouter` fetch, and its `.data` / resource /
route-discovery backend rules. The same public pages and fallback can be static while the
Framework server executes loaders/actions. That combination inherits the integrated variant's
unstable-API and deployment limitations.
