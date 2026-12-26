<!--
Submit to: https://github.com/TanStack/router/issues/new/choose
Repository: https://github.com/TanStack/router
-->

# Solid Start 2.0.0-rc: headers set in client function middleware end up in the URL instead of the HTTP request

Hello,

First of all, thank you for your amazing work on that stack.

I'm working on integrating oidc-spa with TanStack Start Solid 2.0-rc:
https://www-preview.oidc-spa.dev/examples/tanstack-start-solid

Unfortunately I'm hitting a bit of a roadblock with client function middleware.

### Which project does this relate to?

Start (Solid)

### Describe the bug

In `@tanstack/solid-start@2.0.0-rc.12`, when the client part of a function middleware calls
`next({ headers })`, those headers are not sent as HTTP request headers anymore. They get
serialized into the server function payload instead, and for a `GET` server function that payload
is the query string.

That hurts in two ways:

1. **The server never sees the header.** `getRequest().headers.get("Authorization")` is `null`,
   so the classic "attach a bearer token in client middleware, validate it in server middleware"
   pattern no longer works. That's exactly what my adapter does to send the access token.
2. **The token ends up in the URL.** With a `GET` server function, the `Authorization` value is
   written in the query string, so it can leak into access logs, proxies and browser history.

The same code works fine with `@tanstack/solid-start@1.169.7` (Solid 1.9) and with
`@tanstack/react-start`: there the header goes out as a real HTTP header.

### Your Example Website or App

https://github.com/garronej/tanstack-solid-start-v2-client-middleware-headers-repro

### Steps to reproduce

I put together a small repo so you can see it for yourself in a minute:

```bash
git clone https://github.com/garronej/tanstack-solid-start-v2-client-middleware-headers-repro
cd tanstack-solid-start-v2-client-middleware-headers-repro
npm install
npm run dev
```

Open http://localhost:3000 and click **Call the server functions**.

The page calls a `GET` and a `POST` server function. Both use the middleware below, and both
simply return what the server received (the `Authorization` header of `getRequest()`, and the
request URL):

```tsx
const authMiddleware = createMiddleware({ type: "function" }).client(async ({ next }) =>
    next({
        headers: {
            Authorization: `Bearer ${TOKEN}`
        }
    })
);
```

Everything is in
[`src/routes/index.tsx`](https://github.com/garronej/tanstack-solid-start-v2-client-middleware-headers-repro/blob/main/src/routes/index.tsx),
there is no oidc-spa involved.

### Expected behavior

The request carries `Authorization: Bearer my-secret-token` as an HTTP header and the token stays
out of the URL, like it does with Solid Start 1.x and React Start.

### Actual behavior

![Screenshot of the reproduction](https://raw.githubusercontent.com/garronej/tanstack-solid-start-v2-client-middleware-headers-repro/main/screenshot.png)

-   **GET and POST:** the server receives no `Authorization` header
    (`getRequest().headers.get("Authorization")` is `null`).
-   **GET:** the token is in the URL that the browser requests:

    ```
    GET /_serverFn/data/<function id>?args=[{"method":"GET","headers":{"authorization":"Bearer my-secret-token"}}]
    ```

    (query string shown URL-decoded)

### Where I think it comes from

I had a look at the published packages to understand what changed. Take this with a grain of
salt, you know this code far better than I do.

Solid Start 2 sends server function calls through Solid 2's own server functions transport
(`@solidjs/web/server-functions/client`) instead of `serverFnFetcher` from
`@tanstack/start-client-core`.

-   `createClientRpc` in `@tanstack/solid-start/dist/esm/client-rpc.js` passes the call options
    through `encodeSolidStartPayload`.
-   `encodeSolidStartPayload` in `solid-rpc-payload.js` copies `payload.headers` into the
    serialized arguments:

    ```js
    const solidPayload = stripUndefined({
        method: payload.method,
        headers: normalizeHeaders(payload.headers),
        context: stripUndefined(payload.context)
    });
    ```

-   As far as I can tell, nothing then sets these headers on the outgoing `RequestInit`, and on
    the server `handleSolidServerFunctionRequest` doesn't apply them to the request that
    `getRequest()` returns.

On the React side, `serverFnFetcher` builds `new Headers(first.headers)` and passes it to
`fetch`, which is why the header reaches the server there.

I noticed that Solid's transport has a `configureServerFunctionsClient({ prepareRequest })` hook
that can add headers to the outgoing request. Maybe that's where the middleware headers could be
forwarded? I considered using it as a workaround in my adapter, but it's a single global slot, so
a library can't really claim it without stepping on the application's toes.

### Versions

-   `@tanstack/solid-start`: 2.0.0-rc.12
-   `@tanstack/solid-router`: 2.0.0-rc.12
-   `@tanstack/start-client-core`: 1.170.39
-   `solid-js`: 2.0.6
-   `@solidjs/web`: 2.0.6
-   `@solidjs/vite-plugin`: 3.0.1
-   `vite`: 8.4.6
-   Browser: Chrome
-   The reproduction runs with `vite dev`. I also see it in a production build served by Nitro
    (`nitro` 3.0.261103-rc, `vite` 8.4.0).

I'd be glad to test a fix against the adapter as soon as there is one, or to dig further if
that's useful. Thanks again for everything you're building!
