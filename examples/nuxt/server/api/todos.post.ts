import { defineHandler, readValidatedBody } from "nuxt/server";
import { z } from "zod";
import { getUser } from "../oidc";
import { getTodosStore, type TodoItem } from "../data/todos";

export default defineHandler(async event => {
    event.res.headers.set("Cache-Control", "private, no-store");
    const user = await getUser(event.req);
    const { name } = await readValidatedBody(event, z.object({ name: z.string().trim().min(1) }));
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const todo: TodoItem = { id: Date.now(), name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    event.res.status = 201;
    return todo;
});
