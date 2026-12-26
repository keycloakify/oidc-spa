import { oidcEarlyInit } from "oidc-spa/entrypoint";
import { browserRuntimeFreeze } from "oidc-spa/browser-runtime-freeze";
import { tokenSubstitution } from "oidc-spa/token-substitution";
import { DPoP } from "oidc-spa/DPoP";

// Keep this file minimal: do not statically import application code here.
// It must run before anything else.
const { shouldLoadApp } = oidcEarlyInit({
    BASE_URL: process.env.BASE_URL!,
    securityDefenses: {
        ...browserRuntimeFreeze({
            // Exempt APIs that a library you trust needs to patch.
            //excludes: ["fetch"]
        }),
        ...tokenSubstitution({
            // Hostnames, other than the app's own, that may receive tokens.
            //trustedExternalResourceServers: ["api.example.com"]
        }),
        ...DPoP({ mode: "auto" })
    }
});

// False when the page only has to process an authentication response, e.g. in an iframe.
if (shouldLoadApp) {
    // You control how the app loads from here.
    import("./main");
}
