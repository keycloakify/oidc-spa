import type { Route } from "./+types/todo-list-express";
import { useEffect, useRef } from "react";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { fetchWithAuth_express } from "~/oidc";
import type { TodoItem } from "../../../server/data/todos";

export async function clientLoader(): Promise<TodoItem[]> {
    const response = await fetchWithAuth_express("/api/express/todos");
    if (!response.ok) throw response;
    return response.json();
}

export async function clientAction({ request }: Route.ClientActionArgs) {
    const formData = await request.formData();
    const response = await fetchWithAuth_express("/api/express/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: formData.get("todo") })
    });
    if (!response.ok) throw response;
    return { success: true };
}

export default function TodoListExpress() {
    const todos = useLoaderData<typeof clientLoader>();
    const actionData = useActionData<typeof clientAction>();
    const formRef = useRef<HTMLFormElement>(null);
    const isSubmitting = useNavigation().formMethod === "POST";

    useEffect(() => {
        if (actionData?.success) formRef.current?.reset();
    }, [actionData]);

    return (
        <>
            <h1>Todo List (Express)</h1>
            <p>Your personal todo list, backed by Express handlers.</p>
            {todos.length === 0 ? (
                <p className="empty-state">No todos yet.</p>
            ) : (
                <ul className="todo-list">
                    {todos.map(todo => (
                        <li key={todo.id}>{todo.name}</li>
                    ))}
                </ul>
            )}
            <Form method="post" className="todo-form" ref={formRef}>
                <label htmlFor="new-todo">New todo</label>
                <input
                    id="new-todo"
                    name="todo"
                    placeholder="What needs to be done?"
                    disabled={isSubmitting}
                    required
                />
                <button type="submit" disabled={isSubmitting}>
                    {isSubmitting ? "Adding..." : "Add todo"}
                </button>
            </Form>
        </>
    );
}
