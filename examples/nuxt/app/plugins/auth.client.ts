import { enforceLogin } from "../oidc";

export default defineNuxtPlugin(() => {
    const router = useRouter();

    router.beforeEach(async to => {
        if (to.meta.requiresAuth) {
            try {
                await enforceLogin(to, router);
            } catch {
                return "/authentication-error";
            }
        }
    });
});
