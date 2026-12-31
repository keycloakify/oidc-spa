import { Keycloak, type DPoPConfig, type OpenIdProviderMetadata } from "../../src/keycloak-js";
import { assert, type Equals } from "../../src/tools/tsafe/assert";

export async function checkTypes(keycloak: Keycloak, metadata: OpenIdProviderMetadata) {
    assert<Equals<typeof metadata.issuer, string>>;
    assert<Equals<typeof metadata.dpop_signing_alg_values_supported, string[] | undefined>>;

    const dpopConfig: DPoPConfig = { mode: "auto", alg: "ES256", strictStorage: false };
    await keycloak.init({ dpopConfig });
    await keycloak.init({ dpopConfig: { mode: "strict" } });

    // @ts-expect-error "enforced" is the interceptor mode, not the keycloak-js option.
    await keycloak.init({ dpopConfig: { mode: "enforced" } });
    // @ts-expect-error oidc-spa only supports ES256.
    await keycloak.init({ dpopConfig: { mode: "auto", alg: "EdDSA" } });
    // @ts-expect-error oidc-spa cannot guarantee IndexedDB-only storage.
    await keycloak.init({ dpopConfig: { mode: "strict", strictStorage: true } });

    const token = await keycloak.getToken();
    assert<Equals<typeof token, string>>;
    const fetch: typeof globalThis.fetch = keycloak.fetch;
    await fetch(new URL("https://api.test"), { headers: { Authorization: `Bearer ${token}` } });
    await fetch(new Request("https://api.test"));
}
