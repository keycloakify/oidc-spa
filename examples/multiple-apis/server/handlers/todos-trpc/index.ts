import { initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { z } from "zod";
import { getTodosStore, type TodoItem } from "../../data/todos/index.js";
import { getUser_trpc } from "./oidc.js";

const BASE_PATH = "/api/tRPC" as const;

const t = initTRPC.context<{ req: Request }>().create();

const router = t.router({
    todos: t.router({
        list: t.procedure.query(async ({ ctx: { req } }) => {
            const user = await getUser_trpc(req);
            return getTodosStore().readTodos({ userId: user.id });
        }),
        add: t.procedure.input(z.string().trim().min(1)).mutation(async ({ ctx: { req }, input }) => {
            const user = await getUser_trpc(req);
            const store = getTodosStore();
            const userId = user.id;
            const todos = await store.readTodos({ userId });
            const todo: TodoItem = { id: Date.now(), name: input };
            await store.updateTodos({ userId, todos: [...todos, todo] });
        })
    })
});

export type Router = typeof router;

export default {
    BASE_PATH,
    async fetch(request: Request): Promise<Response> {
        const response = await fetchRequestHandler({
            endpoint: BASE_PATH,
            req: request,
            router,
            createContext: ({ req }) => ({ req })
        });
        response.headers.set("Cache-Control", "no-store");
        return response;
    }
};
