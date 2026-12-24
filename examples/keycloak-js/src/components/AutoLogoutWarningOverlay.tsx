import { useEffect, useState } from "react";
import type { AutoLogoutState } from "oidc-spa/client";
import { keycloak } from "~/keycloak";

export function AutoLogoutWarningOverlay() {
    const [autoLogoutState, setAutoLogoutState] = useState<AutoLogoutState>({
        shouldDisplayWarning: false
    });

    useEffect(() => {
        // oidc-spa specific. The adapter exposes the underlying oidc-spa instance.
        const { oidc } = keycloak;
        if (!oidc.isUserLoggedIn) return;

        oidc.setAutoLogoutParams({
            warnUserSecondsBeforeAutoLogout: 30,
            returnToUrl: () => `/inactivity-logout?return_url=${encodeURIComponent(location.href)}`
        });

        const { unsubscribeFromAutoLogoutState } = oidc.subscribeToAutoLogoutState(setAutoLogoutState);
        return unsubscribeFromAutoLogoutState;
    }, []);

    if (!autoLogoutState.shouldDisplayWarning) {
        return null;
    }

    return (
        <div
            className="session-overlay"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="warning-title"
        >
            <div>
                <h2 id="warning-title">Are you still there?</h2>
                <p>You will be logged out in {autoLogoutState.secondsLeftBeforeAutoLogout} seconds.</p>
                <button type="button" onClick={() => autoLogoutState.resetAutoLogoutCountdown()}>
                    Stay signed in
                </button>
            </div>
        </div>
    );
}
