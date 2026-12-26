import { Link, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { OidcInitializationError } from "oidc-spa/tanstack-start-react";

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
    const router = useRouter();

    // On protected routes, beforeLoad: enforceLogin throws this error if oidc-spa
    // fails to initialize. Reloading the page retries initialization.
    if (error instanceof OidcInitializationError) {
        return (
            <article role="alert">
                <h1>Authentication unavailable</h1>
                <p>{error.message}</p>
                <div className="actions">
                    <button type="button" onClick={() => window.location.reload()}>
                        Try again
                    </button>
                    <Link to="/">Return home</Link>
                </div>
            </article>
        );
    }

    return (
        <div>
            <h1>Something went wrong</h1>
            <p>{error instanceof Error ? error.message : "An unexpected error occurred."}</p>
            <button type="button" onClick={() => router.invalidate()}>
                Try again
            </button>{" "}
            <Link to="/">Home</Link>
        </div>
    );
}
