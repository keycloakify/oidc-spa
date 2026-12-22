import type { ReactNode } from "react";
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import type { Route } from "./+types/root";
import { AppHeader } from "./components/AppHeader";
import { AutoLogoutWarningOverlay } from "./components/AutoLogoutWarningOverlay";
import "./app.css";

export function meta() {
    return [
        { title: "Step-up authentication with MFA | oidc-spa" },
        {
            name: "description",
            content: "Request MFA with Keycloak when you enter the Danger Zone."
        }
    ];
}

export function Layout({ children }: { children: ReactNode }) {
    return (
        <html lang="en">
            <head>
                <meta charSet="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
                <Meta />
                <Links />
            </head>
            <body>
                {children}
                <ScrollRestoration />
                <Scripts />
            </body>
        </html>
    );
}

export default function App() {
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

export function HydrateFallback() {
    return null;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
    const message = isRouteErrorResponse(error)
        ? error.status === 404
            ? "Page not found."
            : (typeof error.data === "string" && error.data) || error.statusText || "Request failed."
        : error instanceof Error
        ? error.message
        : "An unexpected error occurred.";

    return (
        <main>
            <h1>Something went wrong</h1>
            <p role="alert">{message}</p>
            <a href="/">Back to home</a>
        </main>
    );
}
