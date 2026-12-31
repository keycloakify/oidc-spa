import { Keycloak } from "oidc-spa/keycloak-js";

export const keycloak = new Keycloak({
    url: import.meta.env.VITE_KEYCLOAK_URL,
    realm: import.meta.env.VITE_KEYCLOAK_REALM,
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID
});

// Initialize once, before mounting React Router.
await keycloak.init({
    onLoad: "check-sso",
    dpopConfig: { mode: "auto" }
});

export const fetchWithAuth: typeof fetch = async (input, init) => {
    await keycloak.updateToken(30);

    const request = new Request(input, init);
    request.headers.set("Authorization", `Bearer ${keycloak.token}`);

    return keycloak.fetch(request);
};
