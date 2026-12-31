import Koa from "koa";
import Router from "@koa/router";
import { bodyParser } from "@koa/bodyparser";
import { toFetchHandler } from "srvx/node";
import { getTodosStore, type TodoItem } from "../../data/todos/index.js";
import { getUser_koa } from "./oidc.js";

const BASE_PATH = "/api/koa" as const;

const api = new Router({ prefix: BASE_PATH });

api.get("/todos", async ctx => {
    const user = await getUser_koa(ctx);
    ctx.body = await getTodosStore().readTodos({ userId: user.id });
});

api.post("/todos", async ctx => {
    const user = await getUser_koa(ctx);
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const { name } = ctx.request.body as { name: string };
    const todo: TodoItem = { id: Date.now(), name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    ctx.status = 201;
    ctx.body = todo;
});

const app = new Koa();
app.use(async (ctx, next) => {
    ctx.set("Cache-Control", "no-store");
    await next();
});
app.use(bodyParser());
app.use(api.routes());

export default {
    BASE_PATH,
    fetch: toFetchHandler(app.callback())
};
