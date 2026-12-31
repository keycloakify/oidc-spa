import { defineNuxtModule, addVitePlugin } from "@nuxt/kit";
import { oidcSpa, type OidcSpaVitePluginParams } from "./vite-plugin";

type ClientManifest = Record<
    string,
    { isEntry?: boolean; css?: string[]; imports?: string[]; dynamicImports?: string[] }
>;

export default defineNuxtModule<OidcSpaVitePluginParams>().with({
    meta: {
        name: "oidc-spa",
        configKey: "oidcSpa"
    },
    setup(options, nuxt) {
        if (nuxt.options.ssr !== false) {
            throw new Error(
                "oidc-spa/nuxt-module currently requires SSR to be disabled. " +
                    "Set `ssr: false` in your nuxt.config.ts."
            );
        }

        // The bootstrap dynamically imports Nuxt's original entry, so its CSS would
        // otherwise only load after JavaScript runs. Keep those styles in the HTML head.
        nuxt.hook("build:manifest", (manifest: ClientManifest) => {
            for (const [entryId, entry] of Object.entries(manifest)) {
                if (!entry.isEntry) continue;

                const originalEntryId = `${entryId}?oidc-spa-original=true`;

                if (!entry.dynamicImports?.includes(originalEntryId)) continue;

                const css = new Set(entry.css);
                const visited = new Set<string>();
                const pending = [originalEntryId];

                while (pending.length > 0) {
                    const id = pending.pop()!;

                    if (visited.has(id)) continue;
                    visited.add(id);

                    const chunk = manifest[id];

                    if (chunk === undefined) continue;
                    chunk.css?.forEach(file => css.add(file));
                    pending.push(...(chunk.imports ?? []));
                }

                entry.css = [...css];
            }
        });

        // Nuxt's development tooling patches these APIs.
        const { browserRuntimeFreeze } = options;
        const options_potentiallyPatched: OidcSpaVitePluginParams =
            nuxt.options.dev && browserRuntimeFreeze
                ? {
                      ...options,
                      browserRuntimeFreeze: {
                          ...browserRuntimeFreeze,
                          excludes: [
                              ...new Set([
                                  ...(browserRuntimeFreeze.excludes ?? []),
                                  "Array",
                                  "Uint8Array",
                                  "Uint32Array"
                              ] as const)
                          ]
                      }
                  }
                : options;

        // Shared Vite builds require global registration so the plugin's config hooks run.
        // Its applyToEnvironment hook selects the client; legacy builds register it there directly.
        addVitePlugin(() => oidcSpa(options_potentiallyPatched), {
            server: nuxt.options.experimental.viteEnvironmentApi === true
        });
    }
});
