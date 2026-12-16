import { createFileRoute } from "@tanstack/react-router";
import { enforceLogin } from "#/oidc";

export const Route = createFileRoute("/_authenticated")({
    // Disabling SSR is required when using enforceLogin
    ssr: false,
    beforeLoad: enforceLogin
});
