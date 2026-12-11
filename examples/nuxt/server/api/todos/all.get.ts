import { defineHandler, createError } from "nuxt/server";
import { getUser } from "../../oidc";
import { getTodosStore } from "../../data/todos";

export default defineHandler(async event => {
    event.res.headers.set("Cache-Control", "private, no-store");
    const user = await getUser(event.req);
    if (!user.isAdmin) {
        throw createError({ status: 403, statusText: "Forbidden" });
    }
    return getTodosStore().readAllTodos();
});
