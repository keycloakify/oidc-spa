import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vite";
import viteReact from "@vitejs/plugin-react";
import rsc from "@vitejs/plugin-rsc";
import { nitro } from "nitro/vite";
import { oidcSpa } from "oidc-spa/vite-plugin";

export default defineConfig(({ isPreview }) => ({
    server: {
        // Build-time prerendering uses Vite preview; keep the custom hostname for dev only.
        strictPort: !isPreview,
        port: 3000,
        // oidc-spa: This hostname is only needed for Auth0.
        host: isPreview ? undefined : "app.localhost"
    },
    resolve: {
        tsconfigPaths: true
    },
    plugins: [
        nitro(),
        tanstackStart({
            rsc: { enabled: true },
            prerender: { enabled: true },
            // If you want to prerender but don't want `spa.enabled: true`
            // You should use examples/tanstack-start instead of this one.
            // Just set `redirectUriPath: "/openid-callback/"` in oidcSpa vite plugin (as bellow)
            // and configure your valid redirect URI on your IAM platform to be, for example:
            // "https://dashboard.mycompany.com/openid-callback/" (instead of just "https://dashboard.mycompany.com/")
            spa: {
                enabled: true,
                // Render the shell at a different URL so Start also prerenders the home.
                // https://github.com/TanStack/router/issues/8741
                maskPath: "/?__spa_shell"
            }
        }),
        rsc(),
        viteReact(),
        oidcSpa({
            enableRoutingCookie: false,
            redirectUriPath: "/openid-callback/",
            browserRuntimeFreeze: {
                enabled: true
            },
            DPoP: {
                enabled: true,
                mode: "auto"
            }
        })
    ]
}));
