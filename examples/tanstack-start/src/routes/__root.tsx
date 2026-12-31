import { HeadContent, Scripts, createRootRoute, Outlet } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppHeader } from "#/components/AppHeader";
import { AutoLogoutWarningOverlay } from "#/components/AutoLogoutWarningOverlay";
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
                title: "TanStack Start Example"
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
    shellComponent: Shell,
    component: RootLayout
});

function Shell({ children }: { children: ReactNode }) {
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

function RootLayout() {
    return (
        <>
            <AppHeader />
            <main>
                <Outlet />
            </main>
            <AutoLogoutWarningOverlay />
        </>
    );
}
