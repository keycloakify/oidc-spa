import type { Route } from "./+types/todo-list-admin";
import { Form, useLoaderData, useNavigation, useRouteError } from "react-router";
import { isRouteErrorResponse } from "react-router";
import type { TodoItem } from "../../../server/data/todos";
import { fetchWithAuth } from "~/oidc";

export async function clientLoader(): Promise<{ userId: string; todos: TodoItem[] }[]> {
    const response = await fetchWithAuth("/api/express/todos/all");
    if (!response.ok) throw response;
    return response.json();
}

export async function clientAction({ request }: Route.ClientActionArgs) {
    const formData = await request.formData();
    const userId = String(formData.get("userId"));
    const todoId = Number(formData.get("todoId"));
    const response = await fetchWithAuth(`/api/express/todos/${encodeURIComponent(userId)}/${todoId}`, {
        method: "DELETE"
    });
    if (!response.ok) throw response;
    return null;
}

export function ErrorBoundary() {
    const error = useRouteError();
    if (!isRouteErrorResponse(error) || error.status !== 403) throw error;
    return <AccessDenied />;
}

function AccessDenied() {
    return (
        <>
            <h1>Access denied</h1>
            <p>You need the admin role to view this page.</p>
        </>
    );
}

export default function TodoListAdmin() {
    const usersTodos = useLoaderData<typeof clientLoader>();
    const isDeleting = useNavigation().formMethod === "POST";

    return (
        <>
            <h1>Todo List Admin</h1>
            <p>Todos from every user, grouped by user ID.</p>
            {usersTodos.length === 0 && <p className="empty-state">No user todos yet.</p>}
            {usersTodos.map(({ userId, todos }) => (
                <section key={userId} className="todo-group">
                    <h2>
                        User: <code>{userId}</code>
                    </h2>
                    {todos.length === 0 ? (
                        <p className="empty-state">No todos.</p>
                    ) : (
                        <ul className="todo-list">
                            {todos.map(todo => (
                                <li key={todo.id}>
                                    <span>{todo.name}</span>
                                    <Form method="post">
                                        <input type="hidden" name="userId" value={userId} />
                                        <input type="hidden" name="todoId" value={todo.id} />
                                        <button
                                            type="submit"
                                            className="button-danger"
                                            disabled={isDeleting}
                                            aria-label={`Delete ${todo.name} for ${userId}`}
                                        >
                                            Delete
                                        </button>
                                    </Form>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ))}
        </>
    );
}
