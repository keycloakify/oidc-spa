import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { oidcSpa } from "oidc-spa/vite-plugin";

export default defineConfig({
    server: {
        port: 3000,
        strictPort: true,
        proxy: {
            "/api": {
                target: "http://127.0.0.1:3001",
                // Preserve the browser-facing host for DPoP proof validation.
                changeOrigin: false
            }
        }
    },
    plugins: [
        oidcSpa({
            browserRuntimeFreeze: { enabled: true },
            tokenSubstitution: { enabled: true },
            DPoP: { enabled: true, mode: "auto" }
        }),
        react()
    ],
    resolve: { tsconfigPaths: true },
    build: { outDir: "dist/client" }
});
