import { createFileRoute } from "@tanstack/react-router";
import { oidcRequestMiddleware } from "#/oidc";
import { getTodosStore } from "#/data/todos";

export const Route = createFileRoute("/api/todos/$userId/$todoId")({
    server: {
        middleware: [oidcRequestMiddleware({ require: "authed request" })],
        handlers: {
            DELETE: async ({ params, context: { oidc } }) => {
                if (!oidc.user.isAdmin) return new Response(null, { status: 403 });
                const todoId = Number(params.todoId);
                if (!Number.isInteger(todoId)) return new Response(null, { status: 400 });
                const store = getTodosStore();
                const userTodos = (await store.readAllTodos()).find(
                    entry => entry.userId === params.userId
                );
                if (userTodos === undefined) return new Response(null, { status: 404 });
                await store.updateTodos({
                    userId: params.userId,
                    todos: userTodos.todos.filter(todo => todo.id !== todoId)
                });
                return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
            }
        }
    }
});
