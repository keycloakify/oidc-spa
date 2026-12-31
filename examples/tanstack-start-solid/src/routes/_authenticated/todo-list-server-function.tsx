import { createSignal, For, Show } from "solid-js";
import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { createServerFn } from "@tanstack/solid-start";
import { z } from "zod";
import { oidcFnMiddleware } from "#/oidc";
import { getTodosStore, type TodoItem } from "#/data/todos";

const getTodos = createServerFn({ method: "GET" })
    .middleware([oidcFnMiddleware({ require: "authed request" })])
    .handler(
        async ({
            context: {
                oidc: { user }
            }
        }) => {
            return getTodosStore().readTodos({ userId: user.id });
        }
    );

const addTodo = createServerFn({ method: "POST" })
    .validator(z.string().trim().min(1))
    .middleware([oidcFnMiddleware({ require: "authed request" })])
    .handler(
        async ({
            data,
            context: {
                oidc: { user }
            }
        }) => {
            const todosStore = getTodosStore();
            const todos = await todosStore.readTodos({ userId: user.id });

            const todo: TodoItem = { id: Date.now(), name: data };

            await todosStore.updateTodos({ userId: user.id, todos: [...todos, todo] });
        }
    );

export const Route = createFileRoute("/_authenticated/todo-list-server-function")({
    loader: () => getTodos(),
    component: TodoList,
    pendingComponent: () => <p>Loading todos...</p>
});

function TodoList() {
    const router = useRouter();
    const todos = Route.useLoaderData();
    const [newTodo, setNewTodo] = createSignal("");
    const [isSubmitting, setIsSubmitting] = createSignal(false);

    async function handleSubmit(event: SubmitEvent) {
        event.preventDefault();

        if (isSubmitting() || newTodo().trim() === "") {
            return;
        }

        setIsSubmitting(true);
        await addTodo({ data: newTodo() });
        setNewTodo("");
        await router.invalidate();
        setIsSubmitting(false);
    }

    return (
        <>
            <h1>Todo List (Server Function)</h1>
            <p>Your personal todo list, backed by a server function.</p>
            <Show when={todos().length !== 0} fallback={<p class="empty-state">No todos yet.</p>}>
                <ul class="todo-list">
                    <For each={todos()}>{todo => <li>{todo.name}</li>}</For>
                </ul>
            </Show>
            <form onSubmit={handleSubmit} class="todo-form">
                <label for="new-todo">New todo</label>
                <input
                    id="new-todo"
                    name="todo"
                    placeholder="What needs to be done?"
                    value={newTodo()}
                    onInput={event => setNewTodo(event.currentTarget.value)}
                    disabled={isSubmitting()}
                    required
                />
                <button type="submit" disabled={isSubmitting() || newTodo().trim() === ""}>
                    {isSubmitting() ? "Adding..." : "Add todo"}
                </button>
            </form>
        </>
    );
}
