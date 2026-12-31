<script setup lang="ts">
import { useAutoLogout } from "../oidc";
import { useRouter } from "vue-router";

const router = useRouter();

const autoLogoutState = useAutoLogout({
    warnUserSecondsBeforeAutoLogout: 30,
    returnToUrl: () =>
        router.resolve({
            path: "/inactivity-logout",
            query: { return_url: location.href }
        }).fullPath
});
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
