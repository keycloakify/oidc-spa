"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { getOidc } from "@/lib/oidc";
import { renderTodosMarkdown } from "./actions";

export default function TodoListRscPage() {
    const [todosNode, setTodosNode] = useState<ReactNode>(<p>Rendering your todos...</p>);

    useEffect(() => {
        let isActive = true;

        (async () => {
            const oidc = await getOidc({ assert: "user logged in" });
            const accessToken = await oidc.getAccessToken();
            const todosNode = await renderTodosMarkdown({
                accessToken,
                emptyFallbackMd: "You have **no todos** at the moment."
            });
            if (!isActive) {
                return;
            }
            setTodosNode(todosNode);
        })();

        return () => {
            isActive = false;
        };
    }, []);

    return (
        <>
            <h1>Todo List (React Server Components)</h1>
            <p>
                These are all your todos, rendered as Markdown <strong>on the server</strong> with{" "}
                <a href="https://github.com/remarkjs/react-markdown">react-markdown</a> using React
                Server Components. The Markdown parser stays out of the browser bundle.
            </p>
            <p className="guide-note">
                Note: This Server Function receives the access token as an argument and validates it
                without a DPoP proof.
            </p>
            {todosNode}
            <p>
                Add todos on the <Link href="/todo-list-trpc">tRPC</Link> or{" "}
                <Link href="/todo-list-api">API</Link> page, then return here to see them rendered as
                Markdown.
            </p>
        </>
    );
}
