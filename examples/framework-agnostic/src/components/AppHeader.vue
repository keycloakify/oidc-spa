<script setup lang="ts">
import { RouterLink } from "vue-router";
import { getOidcSync, useUser } from "../oidc";
import AuthButtonsLoggedIn from "./AuthButtonsLoggedIn.vue";
import AuthButtonsNotLoggedIn from "./AuthButtonsNotLoggedIn.vue";

const oidc = getOidcSync();
const user = useUser();
</script>

<template>
    <header class="app-header">
        <div class="header-inner">
            <RouterLink to="/" class="brand">My App</RouterLink>
            <nav aria-label="Main navigation">
                <RouterLink to="/">Home</RouterLink>
                <RouterLink to="/todo-list-trpc">Todos · tRPC</RouterLink>
                <RouterLink to="/todo-list-api">Todos · API</RouterLink>
                <RouterLink
                    v-if="oidc.isUserLoggedIn && user.canSeeAdminNavigation"
                    to="/todo-list-admin"
                >
                    Admin
                </RouterLink>
            </nav>
            <div class="actions">
                <AuthButtonsLoggedIn v-if="oidc.isUserLoggedIn" />
                <AuthButtonsNotLoggedIn v-else />
            </div>
        </div>
    </header>
</template>
