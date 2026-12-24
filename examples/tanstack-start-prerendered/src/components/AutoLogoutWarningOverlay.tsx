import { useAutoLogout } from "#/oidc";
import { useRouter } from "@tanstack/react-router";

/** See: https://docs.oidc-spa.dev/auto-logout */
export function AutoLogoutWarningOverlay() {
    const router = useRouter();

    const autoLogoutState = useAutoLogout({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () =>
            router.buildLocation({
                to: "/inactivity-logout",
                search: { return_url: location.href }
            }).href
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
