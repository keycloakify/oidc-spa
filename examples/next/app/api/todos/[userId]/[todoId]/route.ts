import { getUser_next } from "@/lib/server/oidc";
import { getTodosStore } from "@/lib/server/data/todos";

export async function DELETE(req: Request, context: RouteContext<"/api/todos/[userId]/[todoId]">) {
    const user = await getUser_next(req);
    if (user instanceof Response) return user;
    if (!user.isAdmin) return new Response(null, { status: 403 });
    const { userId, todoId: value } = await context.params;
    const todoId = Number(value);
    if (!Number.isInteger(todoId)) return new Response(null, { status: 400 });
    const store = getTodosStore();
    const userTodos = (await store.readAllTodos()).find(entry => entry.userId === userId);
    if (userTodos === undefined) return new Response(null, { status: 404 });
    await store.updateTodos({ userId, todos: userTodos.todos.filter(todo => todo.id !== todoId) });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
