import { defineHandler } from "nuxt/server";
import { getUser } from "../oidc";
import { getTodosStore } from "../data/todos";

export default defineHandler(async event => {
    event.res.headers.set("Cache-Control", "private, no-store");
    const user = await getUser(event.req);
    return getTodosStore().readTodos({ userId: user.id });
});
