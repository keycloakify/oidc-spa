<script setup lang="ts">
import { onUnmounted, shallowRef } from "vue";
import { useRouter } from "vue-router";
import type { AutoLogoutState } from "oidc-spa/client";
import { getOidcSync } from "../oidc";

const router = useRouter();
const oidc = getOidcSync();
const autoLogoutState = shallowRef<AutoLogoutState>({ shouldDisplayWarning: false });

if (oidc.isUserLoggedIn) {
    oidc.setAutoLogoutParams({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () =>
            router.resolve({
                path: "/inactivity-logout",
                query: { return_url: location.href }
            }).fullPath
    });

    const { unsubscribeFromAutoLogoutState } = oidc.subscribeToAutoLogoutState(state => {
        autoLogoutState.value = state;
    });

    onUnmounted(unsubscribeFromAutoLogoutState);
}
</script>

<template>
    <div
        v-if="autoLogoutState.shouldDisplayWarning"
        class="session-overlay"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-warning-title"
        aria-describedby="session-warning-description"
    >
        <div>
            <h2 id="session-warning-title">Are you still there?</h2>
            <p id="session-warning-description">
                You will be logged out in {{ autoLogoutState.secondsLeftBeforeAutoLogout }} seconds.
            </p>
            <button type="button" @click="autoLogoutState.resetAutoLogoutCountdown()">
                Stay signed in
            </button>
        </div>
    </div>
</template>
