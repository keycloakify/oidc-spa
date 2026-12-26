import { ErrorComponent, Link } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { OidcInitializationError } from "oidc-spa/react";

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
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

    return <ErrorComponent error={error} />;
}
