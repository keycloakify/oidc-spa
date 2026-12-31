import { getHomeUrlAndValidRedirectUri } from "./earlyInit_homeUrlAndValidRedirectUri";

let mode: "auto" | "enforced" | undefined;

export function getGlobalDPoPInterceptorMode() {
    try {
        getHomeUrlAndValidRedirectUri();
    } catch {
        throw new Error(
            ["oidc-spa: Cannot get global DPoP mode, oidcEarlyInit hasn't been called yet"].join(" ")
        );
    }
    return mode ?? "disabled";
}

export function setGlobalDPoPInterceptorMode(params: { mode: "auto" | "enforced" }) {
    mode = params.mode;
}
