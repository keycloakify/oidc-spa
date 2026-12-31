import { oidcEarlyInit } from "oidc-spa/entrypoint";
import { browserRuntimeFreeze } from "oidc-spa/browser-runtime-freeze";
import { tokenSubstitution } from "oidc-spa/token-substitution";
import { DPoP } from "oidc-spa/DPoP";

// Keep application imports out of this module. Early initialization must run first.
const { shouldLoadApp } = oidcEarlyInit({
    BASE_URL: import.meta.env.BASE_URL,
    // NOTE: All security defenses are optional.
    securityDefenses: {
        ...browserRuntimeFreeze(),
        ...DPoP({ mode: "auto" }),
        ...tokenSubstitution()
    }
});

// An iframe processing a silent authorization response doesn't need to load the app.
if (shouldLoadApp) {
    import("./main");
}
