import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { z } from "zod";

export default function InactivityLogout() {
    const [searchParams] = useSearchParams();
    // Public pages must render without visitor-specific values during prerendering.
    // Keep the HTML and initial hydration consistent, then resolve the return URL in the browser.
    const [returnToUrl, setReturnToUrl] = useState("/");
    useEffect(() => {
        setReturnToUrl(z.url().catch("/").parse(searchParams.get("return_url")));
    }, [searchParams]);

    return (
        <>
            <h1>You have been logged out due to inactivity</h1>
            <p>Sign in again to pick up where you left off.</p>
            <a href={returnToUrl}>Resume to where I was</a>
        </>
    );
}
