import Fastify from "fastify";
import { toFetchHandler } from "srvx/node";
import { getTodosStore, type TodoItem } from "../../data/todos/index.js";
import { getUser_fastify } from "./oidc.js";

const BASE_PATH = "/api/fastify" as const;

const app = Fastify();
app.addHook("onRequest", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
});

app.get(`${BASE_PATH}/todos`, async (req, reply) => {
    const user = await getUser_fastify(req, reply);
    return getTodosStore().readTodos({ userId: user.id });
});

app.post<{ Body: { name: string } }>(`${BASE_PATH}/todos`, async (req, reply) => {
    const user = await getUser_fastify(req, reply);
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const todo: TodoItem = { id: Date.now(), name: req.body.name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    return reply.code(201).send(todo);
});

const handle = toFetchHandler(app.routing);

export default {
    BASE_PATH,
    async fetch(request: Request) {
        await app.ready();
        return handle(request);
    }
};
