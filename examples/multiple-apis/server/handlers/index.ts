import todosExpress from "./todos-express/index.js";
import todosKoa from "./todos-koa/index.js";
import todosFastify from "./todos-fastify/index.js";
import todosHono from "./todos-hono/index.js";
import todosNestjs from "./todos-nestjs/index.js";
import todosTrpc from "./todos-trpc/index.js";

export default {
    async fetch(request: Request, options: { doServeClient: boolean }): Promise<Response> {
        const { doServeClient } = options;
        const pathname = new URL(request.url).pathname;

        for (const { fetch, BASE_PATH } of [
            todosExpress,
            todosKoa,
            todosFastify,
            todosHono,
            todosNestjs,
            todosTrpc
        ]) {
            if (!pathname.startsWith(`${BASE_PATH}/`)) {
                continue;
            }

            return fetch(request);
        }

        if (doServeClient) {
            const { default: serveClient } = await import("./serve-client.js");
            return serveClient.fetch(request);
        } else {
            return new Response("Not found.", {
                status: 404,
                headers: { "Cache-Control": "no-store" }
            });
        }
    }
};
