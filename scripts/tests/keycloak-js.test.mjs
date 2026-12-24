import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

// Use the real framework-agnostic client. Replace only the OIDC session.
const { outputFiles } = await build({
    stdin: {
        contents: `
            export { Keycloak } from "./src/keycloak-js";
            export { setHomeUrlAndValidRedirectUri } from "./src/core/earlyInit_homeUrlAndValidRedirectUri";
            export { setGlobalDPoPInterceptorMode } from "./src/core/earlyInit_DPoP_mode";
        `,
        resolveDir: fileURLToPath(new URL("../../", import.meta.url))
    },
    bundle: true,
    format: "cjs",
    write: false,
    plugins: [
        {
            name: "oidc-session",
            setup(build) {
                build.onLoad({ filter: /[/\\]core[/\\]index\.ts$/ }, () => ({
                    contents: "export const createOidc = globalThis.createOidc;"
                }));
            }
        }
    ]
});

function load({ mode = "disabled", createOidc = () => ({ isUserLoggedIn: false }) } = {}) {
    const configs = [];
    const messages = [];
    const browser = {
        module: { exports: {} },
        URL,
        URLSearchParams,
        window: { location: new URL("https://app.test/"), document: {} },
        navigator: {},
        console: { ...console, info: message => messages.push(message) },
        createOidc: params => {
            configs.push(params);
            return createOidc(params);
        }
    };
    runInNewContext(outputFiles[0].text, browser);
    const { Keycloak, setHomeUrlAndValidRedirectUri, setGlobalDPoPInterceptorMode } =
        browser.module.exports;
    setHomeUrlAndValidRedirectUri({ BASE_URL: "/", redirectUriPath: "/" });
    if (mode !== "disabled") setGlobalDPoPInterceptorMode({ mode });

    const createKeycloak = () =>
        new Keycloak({ url: "https://auth.test", realm: "demo", clientId: "app" });
    return { createKeycloak, configs, messages, browser };
}

for (const mode of ["disabled", "auto", "enforced"]) {
    test(`omitting dpopConfig opts out for this instance only (interceptor: ${mode})`, async () => {
        const { createKeycloak, configs, messages } = load({ mode });
        await createKeycloak().init();
        assert.equal(configs[0].disableDPoP, true);

        if (mode === "disabled") {
            assert.deepEqual(messages, []);
            return;
        }

        const expected = mode === "auto" ? "auto" : "strict";
        assert.equal(messages.length, 1);
        assert.ok(messages[0].includes(`dpopConfig: { mode: "${expected}" }`));
        await createKeycloak().init({ dpopConfig: { mode: expected } });
        assert.equal(configs[1].disableDPoP, undefined);
    });

    for (const [requested, required] of [
        ["auto", "auto"],
        ["strict", "enforced"]
    ]) {
        test(`dpopConfig.mode: ${requested}, interceptor: ${mode}`, async () => {
            const { createKeycloak, configs, messages } = load({ mode });
            const initialized = createKeycloak().init({
                dpopConfig: { mode: requested, alg: "ES256", strictStorage: false }
            });

            if (mode === required) {
                assert.equal(await initialized, false);
                assert.equal(configs[0].disableDPoP, undefined);
            } else {
                await assert.rejects(initialized, error => {
                    assert.ok(error.message.includes(`interceptor mode is "${mode}"`));
                    assert.ok(
                        error.message.includes(`oidcSpa({ DPoP: { enabled: true, mode: "${required}" }`)
                    );
                    assert.ok(error.message.includes(`...DPoP({ mode: "${required}" })`));
                    return true;
                });
                assert.equal(configs.length, 0);
            }
            assert.deepEqual(messages, []);
        });
    }
}

test("strict mode propagates the core error if the provider does not support DPoP", async () => {
    const failure = new Error("oidc-spa: The IdP does not support DPoP");
    const { createKeycloak } = load({
        mode: "enforced",
        createOidc: async () => {
            throw failure;
        }
    });
    await assert.rejects(
        createKeycloak().init({ dpopConfig: { mode: "strict" } }),
        error => error === failure
    );
});

test("JavaScript callers cannot silently request unsupported DPoP settings", async () => {
    const { createKeycloak, configs } = load({ mode: "auto" });
    await assert.rejects(createKeycloak().init({ dpopConfig: {} }), /dpopConfig.mode/);
    await assert.rejects(createKeycloak().init({ dpopConfig: { mode: "auto", alg: "EdDSA" } }), /ES256/);
    await assert.rejects(
        createKeycloak().init({ dpopConfig: { mode: "auto", strictStorage: true } }),
        /strictStorage/
    );
    assert.equal(configs.length, 0);
});

test("detached fetch forwards the original request and headers to the current interceptor", async () => {
    const { createKeycloak, browser } = load({ mode: "auto" });
    const keycloak = createKeycloak();
    await keycloak.init({ dpopConfig: { mode: "auto" } });
    const { fetch } = keycloak;
    const request = new Request("https://api.test/");
    const init = { headers: { Authorization: "Bearer token" } };
    const response = new Response();
    browser.fetch = async (input, options) => {
        assert.equal(input, request);
        assert.equal(options, init);
        assert.equal(options.headers.Authorization, "Bearer token");
        return response;
    };
    assert.equal(await fetch(request, init), response);
});

test("getToken reuses a valid token and returns the new token after renewal", async () => {
    let onTokensChange;
    let renewals = 0;
    const tokens = { accessToken: "first", accessTokenExpirationTime: Date.now() + 60_000 };
    const { createKeycloak } = load({
        createOidc: () => ({
            isUserLoggedIn: true,
            getTokens: async () => tokens,
            subscribeToTokensChange: callback => {
                onTokensChange = callback;
            },
            renewTokens: async () => {
                renewals++;
                onTokensChange({
                    accessToken: "second",
                    accessTokenExpirationTime: Date.now() + 60_000
                });
            }
        })
    });
    const keycloak = createKeycloak();
    const initialized = keycloak.init();
    const token = keycloak.getToken();
    assert.equal(await initialized, true);
    assert.equal(await token, "first");
    assert.equal(renewals, 0);

    tokens.accessTokenExpirationTime = Date.now() + 3_000;
    assert.equal(await keycloak.getToken(), "second");
    assert.equal(await keycloak.getToken(), keycloak.token);
    assert.equal(renewals, 1);
});

test("getToken propagates updateToken errors and rejects if it completes without a token", async () => {
    const keycloak = load().createKeycloak();
    const failure = new Error("refresh failed");
    keycloak.updateToken = async () => {
        throw failure;
    };
    await assert.rejects(keycloak.getToken(), error => error === failure);
    keycloak.updateToken = async () => false;
    await assert.rejects(keycloak.getToken(), { message: "Not authenticated" });
});

test("getToken rejects like keycloak-js before init and after a logged-out check-sso", async () => {
    const keycloak = load().createKeycloak();
    const error = { message: "Unable to update token, no refresh token available." };
    await assert.rejects(keycloak.getToken(), error);
    assert.equal(await keycloak.init(), false);
    await assert.rejects(keycloak.getToken(), error);
});
