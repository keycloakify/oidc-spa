<script setup lang="ts">
import { createKeycloakUtils, isKeycloak } from "oidc-spa/keycloak-utils";
import { assert } from "tsafe";
import { getOidcSync } from "../oidc";

const oidc = getOidcSync();
assert(!oidc.isUserLoggedIn);

const keycloakUtils = isKeycloak({ issuerUri: oidc.issuerUri })
    ? createKeycloakUtils({ issuerUri: oidc.issuerUri })
    : undefined;
</script>

<template>
    <button
        type="button"
        class="button-primary"
        @click="oidc.login({ doesCurrentHrefEnforceLogin: false })"
    >
        Login
    </button>
    <button
        v-if="keycloakUtils"
        type="button"
        @click="
            oidc.login({
                doesCurrentHrefEnforceLogin: false,
                transformAuthorizationUrl: keycloakUtils.transformAuthorizationUrl_register
            })
        "
    >
        Register
    </button>
</template>
