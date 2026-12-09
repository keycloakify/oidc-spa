"use server";

import { Markdown } from "@/components/Markdown.server";
import { getTodosStore } from "@/lib/server/data/todos";
import { getUser_rsc } from "@/lib/server/oidc";

export async function renderTodosMarkdown(params: { accessToken: string; emptyFallbackMd: string }) {
    const { accessToken, emptyFallbackMd } = params;
    const user = await getUser_rsc(accessToken);
    const todos = await getTodosStore().readTodos({ userId: user.id });
    const markdown =
        todos.length === 0
            ? emptyFallbackMd
            : `## Your todos\n\n${todos
                  .map(todo => `- ${todo.name.replace(/\r?\n/g, "\n  ")}`)
                  .join("\n")}`;

    // Next.js serializes the rendered React content; the Markdown parser stays on the server.
    return <Markdown>{markdown}</Markdown>;
}
