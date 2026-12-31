import express from "express";
import { toFetchHandler } from "srvx/node";
import { getTodosStore, type TodoItem } from "../data/todos/index.js";
import { getUser_express } from "../oidc.js";

const BASE_PATH = "/api/express" as const;

const api = express.Router();
api.use(express.json());

api.get("/todos", async (req, res) => {
    const user = await getUser_express(req, res);
    res.json(await getTodosStore().readTodos({ userId: user.id }));
});

api.post("/todos", async (req, res) => {
    const user = await getUser_express(req, res);
    const store = getTodosStore();
    const todos = await store.readTodos({ userId: user.id });
    const todo: TodoItem = { id: Date.now(), name: req.body.name };
    await store.updateTodos({ userId: user.id, todos: [...todos, todo] });
    res.status(201).json(todo);
});

api.get("/todos/all", async (req, res) => {
    const user = await getUser_express(req, res);
    if (!user.isAdmin) {
        res.sendStatus(403);
        return;
    }
    res.json(await getTodosStore().readAllTodos());
});

api.delete("/todos/:userId/:todoId", async (req, res) => {
    const user = await getUser_express(req, res);
    if (!user.isAdmin) {
        res.sendStatus(403);
        return;
    }

    const userId = req.params.userId;
    const todoId = Number(req.params.todoId);
    if (!Number.isInteger(todoId)) {
        res.sendStatus(400);
        return;
    }

    const store = getTodosStore();
    const userTodos = (await store.readAllTodos()).find(entry => entry.userId === userId);
    if (userTodos === undefined) {
        res.sendStatus(404);
        return;
    }
    await store.updateTodos({ userId, todos: userTodos.todos.filter(todo => todo.id !== todoId) });
    res.sendStatus(204);
});

const app = express();
app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});
app.use(BASE_PATH, api);
app.use((_req, res) => {
    res.sendStatus(404);
});

export default {
    BASE_PATH,
    fetch: toFetchHandler(app)
};
