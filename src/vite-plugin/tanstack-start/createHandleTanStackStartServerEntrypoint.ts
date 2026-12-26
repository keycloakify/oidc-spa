import type { HandlerFactoryParams } from "../handlers";
import type { PluginContext } from "rollup";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
    resolveCandidate,
    resolvePackageFile,
    normalizeAbsolute,
    splitId,
    normalizeRequestPath
} from "../utils";
import { getTanstackStartFramework } from "../projectType";

type EntryResolution = {
    absolutePath: string;
    normalizedPath: string;
    watchFiles: string[];
};

const ORIGINAL_QUERY_PARAM = "oidc-spa-original";

export function createHandleTanStackStartServerEntrypoint(params: HandlerFactoryParams) {
    const { resolvedConfig, oidcSpaVitePluginParams } = params;

    const framework = getTanstackStartFramework({
        pluginNames: resolvedConfig.plugins.map(({ name }) => name)
    });

    const entryResolution = (() => {
        const { root } = resolvedConfig;

        const candidate = resolveCandidate({
            root,
            subDirectories: ["src"],
            filenames: ["server.ts", "server.js", "server.tsx", "server.jsx"]
        });

        const entryPath =
            candidate ??
            resolvePackageFile(`@tanstack/${framework}-start`, [
                "dist",
                "plugin",
                "default-entry",
                "server.ts"
            ]);

        const normalized = normalizeAbsolute(entryPath);

        const resolution: EntryResolution = {
            absolutePath: entryPath,
            normalizedPath: normalized,
            watchFiles: [entryPath]
        };

        return resolution;
    })();

    async function load_handleServerEntrypoint(params: {
        id: string;
        pluginContext: PluginContext;
    }): Promise<null | string> {
        if (entryResolution === undefined) {
            return null;
        }

        const { id, pluginContext } = params;
        const { path: rawPath, queryParams } = splitId(id);
        const normalizedRequestPath = normalizeRequestPath(rawPath);
        if (!normalizedRequestPath) {
            return null;
        }

        if (normalizedRequestPath !== entryResolution.normalizedPath) {
            return null;
        }

        const isOriginalRequest = queryParams.getAll(ORIGINAL_QUERY_PARAM).includes("true");

        if (isOriginalRequest) {
            return loadOriginalModule(entryResolution, pluginContext);
        }

        entryResolution.watchFiles.forEach(file => pluginContext.addWatchFile(file));

        const stubSourceCache = [
            `import serverEntry_original from "./${path.basename(
                entryResolution.absolutePath
            )}?${ORIGINAL_QUERY_PARAM}=true";`,
            `import { withOidcSpaServerEntry } from "${(() => {
                switch (framework) {
                    case "react":
                        return "oidc-spa/tanstack-start/server-entry";
                    case "solid":
                        return "oidc-spa/tanstack-start-solid/server-entry";
                }
            })()}";`,
            ``,
            `const serverEntry = withOidcSpaServerEntry({`,
            `    serverEntry_original,`,
            `    resolvedConfigBase: ${JSON.stringify(resolvedConfig.base)},`,
            `    oidcSpaVitePluginParams_redirectUriPath: ${
                JSON.stringify(oidcSpaVitePluginParams.redirectUriPath) ?? "undefined"
            }`,
            `});`,
            ``,
            `export default serverEntry;`
        ].join("\n");

        return stubSourceCache;
    }

    return { load_handleServerEntrypoint };
}

function loadOriginalModule(
    entry: EntryResolution,
    context: { addWatchFile(id: string): void }
): Promise<string> {
    entry.watchFiles.forEach(file => context.addWatchFile(file));
    return fs.readFile(entry.absolutePath, "utf8");
}
