import { Link, useRouter } from "@tanstack/solid-router";
import type { ErrorComponentProps } from "@tanstack/solid-router";
import { OidcInitializationError } from "oidc-spa/tanstack-start-solid";

export function DefaultCatchBoundary(props: ErrorComponentProps) {
    const router = useRouter();

    // On protected routes, beforeLoad: enforceLogin throws this error if oidc-spa
    // fails to initialize. Reloading the page retries initialization.
    if (props.error instanceof OidcInitializationError) {
        return (
            <article role="alert">
                <h1>Authentication unavailable</h1>
                <p>{props.error.message}</p>
                <div class="actions">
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
            <p>{props.error instanceof Error ? props.error.message : "An unexpected error occurred."}</p>
            <button type="button" onClick={() => router.invalidate()}>
                Try again
            </button>{" "}
            <Link to="/">Home</Link>
        </div>
    );
}
