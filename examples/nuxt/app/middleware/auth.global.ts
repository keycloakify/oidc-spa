import { enforceLogin } from "../oidc";

export default defineNuxtRouteMiddleware(async to => {
    if (to.meta.requiresAuth) {
        try {
            await enforceLogin(to);
        } catch {
            return navigateTo("/authentication-error");
        }
    }
});
