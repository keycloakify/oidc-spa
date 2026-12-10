import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { renderServerComponent } from "@tanstack/react-start/rsc";
import { Markdown } from "#/components/Markdown.server";
import { getTodosStore } from "#/data/todos";
import { oidcFnMiddleware } from "#/oidc";

const getTodosMarkdown = createServerFn({ method: "GET" })
    .middleware([oidcFnMiddleware({ require: "authed request" })])
    .handler(
        async ({
            context: {
                oidc: { user }
            }
        }) => {
            const todos = await getTodosStore().readTodos({ userId: user.id });
            const markdown =
                todos.length === 0
                    ? "You have **no todos** at the moment."
                    : `## Your todos\n\n${todos
                          .map(todo => `- ${todo.name.replace(/\r?\n/g, "\n  ")}`)
                          .join("\n")}`;

            // The Markdown parser runs on the server; only the rendered React content is returned.
            return renderServerComponent(<Markdown>{markdown}</Markdown>);
        }
    );

export const Route = createFileRoute("/_authenticated/todo-list-rsc")({
    loader: () => getTodosMarkdown(),
    component: TodoListRsc,
    pendingComponent: () => <p>Rendering your todos...</p>
});

function TodoListRsc() {
    const todosMarkdown = Route.useLoaderData();

    return (
        <>
            <h1>Todo List (React Server Components)</h1>
            <p>
                These are all your todos, rendered as Markdown <strong>on the server</strong> with{" "}
                <a href="https://github.com/remarkjs/react-markdown">react-markdown</a> using React
                Server Components. The Markdown parser stays out of the browser bundle.
            </p>
            {todosMarkdown}
            <p>
                Add todos on the <Link to="/todo-list-server-function">server function</Link> or{" "}
                <Link to="/todo-list-api">API</Link> page, then return here to see them rendered as
                Markdown.
            </p>
        </>
    );
}
