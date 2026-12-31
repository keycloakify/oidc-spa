import { getUser_request } from "~/.server/oidc";
import { getTodosStore } from "~/.server/data/todos";
export async function action({
    request,
    params
}: {
    request: Request;
    params: { userId: string; todoId: string };
}) {
    const user = await getUser_request(request);
    if (!user.isAdmin) throw new Response(null, { status: 403 });
    if (request.method !== "DELETE") throw new Response(null, { status: 405 });
    const todoId = Number(params.todoId);
    if (!Number.isInteger(todoId)) throw new Response(null, { status: 400 });
    const store = getTodosStore();
    const userTodos = (await store.readAllTodos()).find(entry => entry.userId === params.userId);
    if (userTodos === undefined) throw new Response(null, { status: 404 });
    await store.updateTodos({
        userId: params.userId,
        todos: userTodos.todos.filter(todo => todo.id !== todoId)
    });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
