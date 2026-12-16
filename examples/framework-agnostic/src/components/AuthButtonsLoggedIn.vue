<script setup lang="ts">
import { RouterLink } from "vue-router";
import { assert } from "tsafe";
import { getOidcSync, useUser } from "../oidc";

const oidc = getOidcSync();
assert(oidc.isUserLoggedIn);

const user = useUser();
const homeUrl = import.meta.env.BASE_URL;
</script>

<template>
    <RouterLink to="/account" class="avatar" aria-label="Open your account">
        <img :src="user.avatarImgUrl" :alt="`${user.displayName}'s avatar`" width="32" height="32" />
    </RouterLink>
    <button type="button" @click="oidc.logout({ returnToUrl: homeUrl })">Logout</button>
</template>
