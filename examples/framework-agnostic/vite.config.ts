import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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
    plugins: [react()],
    resolve: { tsconfigPaths: true },
    build: { outDir: "dist/client" }
});
