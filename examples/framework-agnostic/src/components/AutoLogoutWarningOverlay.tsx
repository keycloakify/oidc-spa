import { useEffect, useState } from "react";
import type { AutoLogoutState } from "oidc-spa/client";
import { getOidcSync } from "~/oidc";

export function AutoLogoutWarningOverlay() {
    const [autoLogoutState, setAutoLogoutState] = useState<AutoLogoutState>({
        shouldDisplayWarning: false
    });

    useEffect(() => {
        const oidc = getOidcSync();

        if (!oidc.isUserLoggedIn) {
            return;
        }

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
        <div className="session-overlay">
            <div>
                <h2>Still there?</h2>
                <p>Move your mouse, press a key or tap the screen to stay signed in.</p>
                <p>You will be logged out in {autoLogoutState.secondsLeftBeforeAutoLogout} seconds.</p>
            </div>
        </div>
    );
}
