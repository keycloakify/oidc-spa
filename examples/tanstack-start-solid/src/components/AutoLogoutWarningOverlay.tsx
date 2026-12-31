import { useAutoLogout } from "#/oidc";
import { Show } from "solid-js";
import { useRouter } from "@tanstack/solid-router";

/** See: https://docs.oidc-spa.dev/auto-logout */
export function AutoLogoutWarningOverlay() {
    const router = useRouter();

    const { shouldDisplayWarning, secondsLeftBeforeAutoLogout } = useAutoLogout({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () =>
            router.buildLocation({
                to: "/inactivity-logout",
                search: { return_url: location.href }
            }).href
    });

    return (
        <Show when={shouldDisplayWarning()}>
            <div class="session-overlay">
                <div>
                    <h2>Are you still there?</h2>
                    <p>You will be logged out in {secondsLeftBeforeAutoLogout()} seconds.</p>
                </div>
            </div>
        </Show>
    );
}
