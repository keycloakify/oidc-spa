# oidc-spa without the Vite plugin

oidc-spa has to initialize before the rest of your app. Its Vite plugin takes care of that by
wrapping your entry point. This example shows how to write that entry point yourself, which is
what you need if:

-   You use another bundler, such as webpack or Rspack.
-   You use Vite, but want control over how your app loads.

The example is built with webpack. If you use Vite, see [Using Vite](#using-vite).

This README covers only that setup. The app is a reduced version of the
[React Router Declarative example](../react-router-declarative/README.md). See that example for
provider configuration, the API and deployment.

## Run locally

Use Node.js 22.22 or newer. From this example's directory:

```sh
npm install
npm run dev
```

Open **http://app.localhost:3000**.

## Set up oidc-spa

### 1. Create the entry point

[`src/main.earlyInit.ts`](src/main.earlyInit.ts) calls `oidcEarlyInit()`, then loads the app:

```ts
import { oidcEarlyInit } from "oidc-spa/entrypoint";
import { browserRuntimeFreeze } from "oidc-spa/browser-runtime-freeze";
import { tokenSubstitution } from "oidc-spa/token-substitution";
import { DPoP } from "oidc-spa/DPoP";

const { shouldLoadApp } = oidcEarlyInit({
    BASE_URL: process.env.BASE_URL!,
    securityDefenses: {
        ...browserRuntimeFreeze(),
        ...tokenSubstitution(),
        ...DPoP({ mode: "auto" })
    }
});

if (shouldLoadApp) {
    import("./main");
}
```

-   **Keep `import("./main")` dynamic.** A static import would run your code and its dependencies
    before the defenses are in place. For the same reason, don't import application code in this file.
-   **`shouldLoadApp`** is `false` when the page only has to process an authentication response,
    for example in the iframe used to restore the session. There is no need to load the app then.
-   **You control how the app loads.** Put anything that must happen before it inside the `if`,
    ahead of the import.

### 2. Make it the webpack entry

In [`webpack.config.js`](webpack.config.js):

```js
// Path the app is hosted under, e.g. "/" or "/dashboard/".
const BASE_URL = "/";

export default {
    entry: "./src/main.earlyInit.ts",
    output: { publicPath: BASE_URL /* ... */ },
    plugins: [
        new webpack.DefinePlugin({ "process.env.BASE_URL": JSON.stringify(BASE_URL) })
        // ...
    ]
};
```

If you serve your assets from a CDN, set `publicPath` to the CDN's URL and keep `BASE_URL` as the
path of the app itself.

### 3. Name the JavaScript files as oidc-spa expects

```js
output: {
    filename: "assets/[name]-[contenthash:8].js",
    chunkFilename: "assets/[name]-[contenthash:8].js"
}
```

`tokenSubstitution` also stops scripts from downloading your app's own JavaScript files with
`fetch()` or `XMLHttpRequest`. It recognizes them by the naming convention Vite uses: an `assets`
directory and an 8-character hash. **With other file names, this protection is silently inactive.**
The rest of token substitution doesn't depend on it.

## Security defenses

This example enables all three. Each one is optional: to leave it out, remove its import and
its line in `securityDefenses`.

| Defense                                                                                            | What it does                                                                              | Options                                                                    |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [`browserRuntimeFreeze`](https://docs.oidc-spa.dev/v/v10/security-features/browser-runtime-freeze) | Prevents scripts from replacing sensitive browser APIs such as `fetch`.                   | `excludes`: APIs that a library you trust needs to patch.                  |
| [`tokenSubstitution`](https://docs.oidc-spa.dev/v/v10/security-features/token-substitution)        | Gives application code placeholders. The real tokens are inserted when a request is sent. | `trustedExternalResourceServers`: other hostnames that may receive tokens. |
| [`DPoP`](https://docs.oidc-spa.dev/v/v10/security-features/DPoP)                                   | Binds tokens to a key held by the browser, so a stolen token can't be used on its own.    | `mode`: `"auto"` when the provider supports it, or `"enforced"`.           |

The API is served from the app's own hostname here, so `tokenSubstitution()` needs no options.
If yours is on another hostname, list it:

```ts
...tokenSubstitution({ trustedExternalResourceServers: ["api.example.com"] })
```

## Environment variables

webpack's `dotenv` option exposes only the `PUBLIC_*` variables of [`.env`](.env) to the frontend.
The others, including the introspection secret, stay on the server.

## Using Vite

Without the plugin, a Vite project needs the same entry point. Steps 2 and 3 don't apply.

1. Remove `oidcSpa()` from `vite.config.ts`.
2. Create `src/main.earlyInit.ts` as in step 1, with Vite's own base path:

    ```ts
    BASE_URL: import.meta.env.BASE_URL,
    ```

3. Load it from `index.html`:

    ```diff
    - <script type="module" src="/src/main.tsx"></script>
    + <script type="module" src="/src/main.earlyInit.ts"></script>
    ```

Vite's default file names already match what `tokenSubstitution` expects. Keep that in mind if
you customize `build.assetsDir` or the output file names.

## Using another bundler

The same three steps apply to Rspack and others: load the early initialization file first,
import the app dynamically, and keep the file naming.
