import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import stylesheetUrl from "#/styles.css?url";

export const Route = createRootRoute({
    head: () => ({
        meta: [
            {
                charSet: "utf-8"
            },
            {
                name: "viewport",
                content: "width=device-width, initial-scale=1"
            },
            {
                title: "TanStack Start Prerendered Example"
            }
        ],
        links: [
            { rel: "stylesheet", href: stylesheetUrl },
            { rel: "icon", type: "image/svg+xml", href: "/favicon-light.svg" },
            {
                rel: "icon",
                type: "image/svg+xml",
                href: "/favicon-dark.svg",
                media: "(prefers-color-scheme: dark)"
            }
        ]
    }),
    shellComponent: RootDocument
});

function RootDocument({ children }: { children: ReactNode }) {
    return (
        <html lang="en">
            <head>
                <HeadContent />
            </head>
            <body>
                {children}
                <Scripts />
            </body>
        </html>
    );
}
