import { defineHandler, createError, getRouterParam } from "nuxt/server";
import { getUser } from "../../../oidc";
import { getTodosStore } from "../../../data/todos";

export default defineHandler(async event => {
    event.res.headers.set("Cache-Control", "no-store");
    const user = await getUser(event.req);
    if (!user.isAdmin) throw createError({ status: 403 });
    const userId = getRouterParam(event, "userId")!;
    const todoId = Number(getRouterParam(event, "todoId"));
    if (!Number.isInteger(todoId)) throw createError({ status: 400 });
    const store = getTodosStore();
    const userTodos = (await store.readAllTodos()).find(entry => entry.userId === userId);
    if (userTodos === undefined) throw createError({ status: 404 });
    await store.updateTodos({ userId, todos: userTodos.todos.filter(todo => todo.id !== todoId) });
    event.res.status = 204;
});
