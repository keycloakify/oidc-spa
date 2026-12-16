import type { Route } from "./+types/todo-list-trpc";
import { useEffect, useRef } from "react";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { getOidc } from "~/oidc";

export function clientLoader() {
    return trpc.todos.list.query();
}

export async function clientAction({ request }: Route.ClientActionArgs) {
    const formData = await request.formData();
    await trpc.todos.add.mutate(String(formData.get("todo") ?? ""));
    return { success: true };
}

export default function TodoListTrpc() {
    const todos = useLoaderData<typeof clientLoader>();
    const actionData = useActionData<typeof clientAction>();
    const formRef = useRef<HTMLFormElement>(null);
    const isSubmitting = useNavigation().formMethod === "POST";

    useEffect(() => {
        if (actionData?.success) formRef.current?.reset();
    }, [actionData]);

    return (
        <>
            <h1>Todo List (tRPC)</h1>
            <p>Your personal todo list, backed by tRPC.</p>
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

const trpc = createTRPCClient<import("../../../server/handlers/todos-trpc.js").Router>({
    links: [
        httpBatchLink({
            url: "/api/trpc" satisfies typeof import("../../../server/handlers/todos-trpc.js")["default"]["BASE_PATH"],
            headers: async () => {
                const oidc = await getOidc();

                return {
                    // oidc-spa's interceptor transparently applies DPoP when supported and enabled in vite.config.ts.
                    Authorization: oidc.isUserLoggedIn
                        ? `Bearer ${await oidc.getAccessToken()}`
                        : undefined
                };
            }
        })
    ]
});
