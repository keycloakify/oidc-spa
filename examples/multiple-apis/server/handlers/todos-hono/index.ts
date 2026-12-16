import { Hono } from "hono";
import { getTodosStore, type TodoItem } from "../../data/todos/index.js";
import { getUser_hono } from "./oidc.js";

const BASE_PATH = "/api/hono" as const;

const api = new Hono().basePath(BASE_PATH);
api.use(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
});

api.get("/todos", async c => {
    const user = await getUser_hono(c.req);
    return c.json(await getTodosStore().readTodos({ userId: user.id }));
});

api.post("/todos", async c => {
    const user = await getUser_hono(c.req);
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const { name } = await c.req.json<{ name: string }>();
    const todo: TodoItem = { id: Date.now(), name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    return c.json(todo, 201);
});

export default {
    BASE_PATH,
    fetch: api.fetch
};
