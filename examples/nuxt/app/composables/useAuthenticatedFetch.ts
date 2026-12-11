import { getOidc } from "../oidc";

export function useAuthenticatedFetch() {
    const {
        app: { baseURL }
    } = useRuntimeConfig();

    return $fetch.create({
        baseURL,
        async onRequest({ options }) {
            const oidc = await getOidc();
            if (oidc.isUserLoggedIn) {
                // oidc-spa's interceptor transparently applies DPoP when supported and enabled in nuxt.config.ts.
                options.headers.set("Authorization", `Bearer ${await oidc.getAccessToken()}`);
            }
        }
    });
}
