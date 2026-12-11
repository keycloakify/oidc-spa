import { getUser_next } from "@/lib/server/oidc";
import { getTodosStore, type TodoItem } from "@/lib/server/data/todos";

export async function GET(req: Request) {
    const user = await getUser_next(req);
    if (user instanceof Response) return user;
    return Response.json(await getTodosStore().readTodos({ userId: user.id }), {
        headers: { "Cache-Control": "no-store" }
    });
}

export async function POST(req: Request) {
    const user = await getUser_next(req);
    if (user instanceof Response) return user;
    const { name } = await req.json();
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const todo: TodoItem = { id: Date.now(), name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    return Response.json(todo, { status: 201, headers: { "Cache-Control": "no-store" } });
}
