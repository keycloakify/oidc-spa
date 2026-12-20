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

api.delete("/todos", async (req, res) => {
    const user = await getUser_express(req, res);

    // The browser checks the ID token for navigation. The API must enforce MFA itself.
    if (user.acr !== "eidas2") {
        res.status(403).json({ error: "Deleting todos requires MFA." });
        return;
    }

    await getTodosStore().updateTodos({ userId: user.id, todos: [] });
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
