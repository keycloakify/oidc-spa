import { createSignal, For, Show } from "solid-js";
import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { fetchWithAuth } from "#/oidc";
import type { TodoItem } from "#/data/todos";

export const Route = createFileRoute("/_authenticated/todo-list-admin")({
    loader: async () => {
        const response = await fetchWithAuth("/api/todos/all");
        if (!response.ok) throw response;
        const usersTodos: { userId: string; todos: TodoItem[] }[] = await response.json();
        return usersTodos;
    },
    component: TodoListAdmin,
    pendingComponent: () => <p>Loading todos...</p>,
    errorComponent: props => {
        if (!(props.error instanceof Response) || props.error.status !== 403) {
            throw props.error;
        }
        return <AccessDenied />;
    }
});

function AccessDenied() {
    return (
        <>
            <h1>Access denied</h1>
            <p>You need the admin role to view this page.</p>
        </>
    );
}

function TodoListAdmin() {
    const router = useRouter();
    const usersTodos = Route.useLoaderData();
    const [isDeleting, setIsDeleting] = createSignal(false);

    async function handleDelete(userId: string, todoId: number) {
        if (isDeleting()) {
            return;
        }

        setIsDeleting(true);
        const response = await fetchWithAuth(`/api/todos/${encodeURIComponent(userId)}/${todoId}`, {
            method: "DELETE"
        });
        if (!response.ok) throw response;
        await router.invalidate();
        setIsDeleting(false);
    }

    return (
        <>
            <h1>Todo List Admin</h1>
            <p>Todos from every user, grouped by user ID.</p>
            <Show when={usersTodos().length === 0}>
                <p class="empty-state">No user todos yet.</p>
            </Show>
            <For each={usersTodos()}>
                {({ userId, todos }) => (
                    <section class="todo-group">
                        <h2>
                            User: <code>{userId}</code>
                        </h2>
                        <Show when={todos.length !== 0} fallback={<p class="empty-state">No todos.</p>}>
                            <ul class="todo-list">
                                <For each={todos}>
                                    {todo => (
                                        <li>
                                            <span>{todo.name}</span>
                                            <button
                                                type="button"
                                                class="button-danger"
                                                disabled={isDeleting()}
                                                aria-label={`Delete ${todo.name} for ${userId}`}
                                                onClick={() => handleDelete(userId, todo.id)}
                                            >
                                                Delete
                                            </button>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </Show>
                    </section>
                )}
            </For>
        </>
    );
}
