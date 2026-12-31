import { createFileRoute } from "@tanstack/react-router";
import { oidcRequestMiddleware } from "#/oidc";
import { getTodosStore } from "#/data/todos";

export const Route = createFileRoute("/api/todos/all")({
    server: {
        middleware: [oidcRequestMiddleware({ require: "authed request" })],
        handlers: {
            GET: async ({ context: { oidc } }) => {
                if (!oidc.user.isAdmin) return new Response(null, { status: 403 });
                return Response.json(await getTodosStore().readAllTodos(), {
                    headers: { "Cache-Control": "no-store" }
                });
            }
        }
    }
});
