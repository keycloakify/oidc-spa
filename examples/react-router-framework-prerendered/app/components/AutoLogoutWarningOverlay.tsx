import { useAutoLogout } from "~/oidc";
import { href } from "react-router";

/** See: https://docs.oidc-spa.dev/auto-logout */
export function AutoLogoutWarningOverlay() {
    const autoLogoutState = useAutoLogout({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () =>
            `${href("/inactivity-logout")}?return_url=${encodeURIComponent(location.href)}`
    });

    if (!autoLogoutState.shouldDisplayWarning) {
        return null;
    }

    return (
        <div className="session-overlay">
            <div>
                <h2>Are you still there?</h2>
                <p>You will be logged out in {autoLogoutState.secondsLeftBeforeAutoLogout} seconds.</p>
            </div>
        </div>
    );
}
