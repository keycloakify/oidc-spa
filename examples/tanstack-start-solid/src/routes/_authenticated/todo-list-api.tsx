import { createSignal, For, Show } from "solid-js";
import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { fetchWithAuth } from "#/oidc";
import type { TodoItem } from "#/data/todos";

export const Route = createFileRoute("/_authenticated/todo-list-api")({
    loader: async () => {
        const response = await fetchWithAuth("/api/todos");

        const todos: TodoItem[] = await response.json();
        return todos;
    },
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

        await fetchWithAuth("/api/todos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: newTodo() })
        });

        setNewTodo("");
        await router.invalidate();
        setIsSubmitting(false);
    }

    return (
        <>
            <h1>Todo List (API)</h1>
            <p>Your personal todo list, backed by an API route.</p>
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
