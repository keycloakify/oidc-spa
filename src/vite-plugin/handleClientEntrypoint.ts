import type { OidcSpaVitePluginParams } from "./vite-plugin";
import type { ResolvedConfig } from "vite";
import type { PluginContext, InputOption } from "rollup";
import { promises as fs, readFileSync, existsSync } from "node:fs";
import * as path from "node:path";
import { assert } from "../tools/tsafe/assert";
import type { Equals } from "../tools/tsafe/Equals";
import { getTanstackStartFramework, type ProjectType } from "./projectType";
import {
    resolveCandidate,
    resolvePackageFile,
    normalizeAbsolute,
    splitId,
    normalizeRequestPath
} from "./utils";

type EntryResolution = {
    absolutePath: string;
    normalizedPath: string;
    watchFiles: string[];
};

const ORIGINAL_QUERY_PARAM = "oidc-spa-original";

const REACT_ROUTER_ENTRY_CANDIDATES = [
    "entry.client.tsx",
    "entry.client.ts",
    "entry.client.jsx",
    "entry.client.js"
];

const TANSTACK_ENTRY_CANDIDATES = ["client.tsx", "client.ts", "client.jsx", "client.js"];

export function createHandleClientEntrypoint(params: {
    oidcSpaVitePluginParams: OidcSpaVitePluginParams;
    resolvedConfig: ResolvedConfig;
    projectType: ProjectType;
}) {
    const { oidcSpaVitePluginParams, resolvedConfig, projectType } = params;

    const entryResolution = resolveEntryForProject({
        config: resolvedConfig,
        projectType
    });

    function getClientEntrypointSource(params: {
        applicationEntrypointImportSpecifier: string;
        // The application's home can differ from Vite's asset base.
        BASE_URL?: string;
    }): string {
        const { applicationEntrypointImportSpecifier } = params;
        const {
            browserRuntimeFreeze,
            tokenSubstitution,
            DPoP,
            enableRoutingCookie: enableRoutingCookie_params,
            redirectUriPath
        } = oidcSpaVitePluginParams ?? {};

        const enableRoutingCookie = (() => {
            if (enableRoutingCookie_params !== undefined) {
                return enableRoutingCookie_params;
            }

            if (projectType === "tanstack-start") {
                return true;
            }

            return undefined;
        })();

        return [
            // prettier-ignore
            `import { oidcEarlyInit } from "oidc-spa/entrypoint";`,
            // prettier-ignore
            !browserRuntimeFreeze ? "" : `import { browserRuntimeFreeze } from "oidc-spa/browser-runtime-freeze";`,
            // prettier-ignore
            !DPoP ? "" : `import { DPoP } from "oidc-spa/DPoP";`,
            // prettier-ignore
            !tokenSubstitution ? "" : `import { tokenSubstitution } from "oidc-spa/token-substitution";`,
            `const { shouldLoadApp } = oidcEarlyInit({`,
            // prettier-ignore
            `BASE_URL: ${(() => { switch (projectType) { case "nuxt": return "__NUXT__.config.app.baseURL"; default: return JSON.stringify(params.BASE_URL ?? resolvedConfig.base); } })()},`,
            `securityDefenses: {`,
            // prettier-ignore
            !browserRuntimeFreeze ? "" : `...browserRuntimeFreeze(${paramsToJsLiteral(browserRuntimeFreeze)}),`,
            // prettier-ignore
            !DPoP ? "" : `...DPoP(${paramsToJsLiteral(DPoP)}),`,
            // prettier-ignore
            !tokenSubstitution ? "" : `...tokenSubstitution(${paramsToJsLiteral_tokenSubstitution(tokenSubstitution)}),`,
            `},`,
            // prettier-ignore
            enableRoutingCookie === undefined ? "" : `enableRoutingCookie: ${enableRoutingCookie ? "true" : "false"},`,
            // prettier-ignore
            redirectUriPath === undefined ? "" : `redirectUriPath: ${JSON.stringify(redirectUriPath)},`,
            `});`,
            ``,
            `if (shouldLoadApp) {`,
            `import(${JSON.stringify(applicationEntrypointImportSpecifier)});`,
            `}`
        ].join("\n");

        function paramsToJsLiteral(
            params:
                | Exclude<typeof browserRuntimeFreeze, false | undefined>
                | Exclude<typeof DPoP, false | undefined>
        ): string {
            const { enabled, ...rest } = params;
            return JSON.stringify(rest);
        }

        function paramsToJsLiteral_tokenSubstitution(
            params: Exclude<typeof tokenSubstitution, false | undefined>
        ): string {
            const {
                enabled,
                trustedExternalResourceServers = [],
                trustedExternalServiceWorkerSources = [],
                ...rest
            } = params;

            assert<Equals<typeof rest, {}>>;

            const mustacheStrToJsTemplateStringLiteral = (mustacheStr: string) =>
                `\`${mustacheStr.replace(/{{/g, "${").replace(/}}/g, "}")}\``;

            const arrToJsLiteral = (arr: string[]) =>
                [
                    "[",
                    `${arr.map(mStr => mustacheStrToJsTemplateStringLiteral(mStr)).join(", ")}`,
                    "]"
                ].join(" ");

            return [
                "{",
                `trustedExternalResourceServers: ${arrToJsLiteral(trustedExternalResourceServers)},`,
                `trustedExternalServiceWorkerSources: ${arrToJsLiteral(
                    trustedExternalServiceWorkerSources
                )},`,
                "}"
            ].join(" ");
        }
    }

    async function load_handleClientEntrypoint(params: {
        id: string;
        pluginContext: PluginContext;
        doUseOriginalEntrypoint: boolean;
        buildMarker?: string;
    }): Promise<null | string> {
        const { id, pluginContext, doUseOriginalEntrypoint, buildMarker } = params;
        const { path: rawPath, queryParams } = splitId(id);

        const normalizedRequestPath = normalizeRequestPath(rawPath);
        const isMatch =
            normalizedRequestPath && normalizedRequestPath === entryResolution.normalizedPath;

        if (!isMatch) {
            return null;
        }

        const isOriginalRequest =
            doUseOriginalEntrypoint || queryParams.getAll(ORIGINAL_QUERY_PARAM).includes("true");

        if (isOriginalRequest) {
            entryResolution.watchFiles.forEach(file => pluginContext.addWatchFile(file));
            const originalSource = await fs.readFile(entryResolution.absolutePath, "utf8");
            return buildMarker === undefined ? originalSource : `${buildMarker}\n${originalSource}`;
        }

        entryResolution.watchFiles.forEach(file => pluginContext.addWatchFile(file));

        return getClientEntrypointSource({
            applicationEntrypointImportSpecifier: `./${path.basename(
                entryResolution.absolutePath
            )}?${ORIGINAL_QUERY_PARAM}=true`
        });
    }

    return { load_handleClientEntrypoint, getClientEntrypointSource };
}

function resolveEntryForProject({
    config,
    projectType
}: {
    config: ResolvedConfig;
    projectType: ProjectType;
}): EntryResolution {
    const root = config.root;

    switch (projectType) {
        case "tanstack-start": {
            const candidate = resolveCandidate({
                root,
                subDirectories: ["src"],
                filenames: TANSTACK_ENTRY_CANDIDATES
            });

            const entryPath =
                candidate ??
                resolvePackageFile(
                    `@tanstack/${getTanstackStartFramework({
                        pluginNames: config.plugins.map(({ name }) => name)
                    })}-start`,
                    ["dist", "plugin", "default-entry", "client.tsx"]
                );

            const normalized = normalizeAbsolute(entryPath);

            const resolution: EntryResolution = {
                absolutePath: entryPath,
                normalizedPath: normalized,
                watchFiles: candidate ? [entryPath] : []
            };

            return resolution;
        }

        case "react-router-framework": {
            const frameworkEntry = (
                config as ResolvedConfig & {
                    __reactRouterPluginContext?: { entryClientFilePath?: string };
                }
            ).__reactRouterPluginContext?.entryClientFilePath;
            const candidate = resolveCandidate({
                root,
                subDirectories: ["app"],
                filenames: REACT_ROUTER_ENTRY_CANDIDATES
            });

            const entryPath =
                frameworkEntry ??
                candidate ??
                resolvePackageFile("@react-router/dev", [
                    "dist",
                    "config",
                    "defaults",
                    "entry.client.tsx"
                ]);

            const normalized = normalizeAbsolute(entryPath);

            const resolution: EntryResolution = {
                absolutePath: entryPath,
                normalizedPath: normalized,
                watchFiles: candidate ? [entryPath] : []
            };

            return resolution;
        }

        case "nuxt": {
            // With Vite's Environment API, Nuxt keeps the client input on its environment.
            const build = (config.environments?.client?.build ?? config.build) as typeof config.build & {
                rolldownOptions?: { input?: InputOption };
            };
            const input = build.rolldownOptions?.input ?? build.rollupOptions?.input;

            let entryPath: string;

            if (typeof input === "string") {
                entryPath = input;
            } else if (Array.isArray(input)) {
                assert(input.length > 0, "Nuxt client build input array is empty");
                entryPath = input[0];
            } else if (input && typeof input === "object") {
                const inputRecord = input;
                assert(
                    Object.keys(inputRecord).length > 0,
                    "Nuxt client build input object must contain at least one entry"
                );
                entryPath = Object.values(inputRecord)[0];
            } else {
                throw new Error(
                    "Could not resolve Nuxt entry point from Vite config. " +
                        "The client build input is undefined or has an unexpected type."
                );
            }

            // Ensure entryPath is absolute before normalizing.
            // Nuxt's build input can be relative, but Vite resolves IDs to absolute paths.
            const absoluteEntryPath = path.isAbsolute(entryPath)
                ? entryPath
                : path.resolve(root, entryPath);

            const normalized = normalizeAbsolute(absoluteEntryPath);

            const resolution: EntryResolution = {
                absolutePath: absoluteEntryPath,
                normalizedPath: normalized,
                // Nuxt's entry is generated/virtual and managed internally; watching not needed
                watchFiles: []
            };

            return resolution;
        }

        case "other": {
            const indexHtmlPath = (() => {
                const rollupInput = config.build.rollupOptions?.input;

                const htmlCandidates: string[] = [];

                const addCandidate = (maybePath: string) => {
                    const candidate = path.isAbsolute(maybePath)
                        ? maybePath
                        : path.resolve(root, maybePath);

                    if (path.extname(candidate).toLowerCase() === ".html") {
                        htmlCandidates.push(candidate);
                    }
                };

                if (typeof rollupInput === "string") {
                    addCandidate(rollupInput);
                } else if (Array.isArray(rollupInput)) {
                    rollupInput.forEach(addCandidate);
                } else if (rollupInput && typeof rollupInput === "object") {
                    Object.values(rollupInput).forEach(addCandidate);
                }

                if (htmlCandidates.length > 1) {
                    throw new Error(
                        [
                            "oidc-spa: Multiple HTML inputs detected in Vite configuration.",
                            `Found: ${htmlCandidates.join(", ")}.`,
                            "No worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                            "Please refer to the documentation for more details."
                        ].join(" ")
                    );
                }

                const defaultIndexHtml = path.resolve(root, "index.html");

                const indexHtmlPath =
                    htmlCandidates[0] ?? (existsSync(defaultIndexHtml) ? defaultIndexHtml : undefined);

                if (indexHtmlPath === undefined) {
                    throw new Error(
                        [
                            "oidc-spa: Could not locate index.html.",
                            "Checked Vite rollupOptions.input for HTML entries and the default index.html at the project root.",
                            "No worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                            "Please refer to the documentation for more details."
                        ].join(" ")
                    );
                }

                return indexHtmlPath;
            })();

            const indexHtmlContent = readFileSync(indexHtmlPath, "utf8");

            const bodyMatch = indexHtmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
            const bodyContent = bodyMatch?.[1] ?? indexHtmlContent;

            const moduleScriptSrcs: string[] = [];
            const scriptRegex =
                /<script\b[^>]*\btype\s*=\s*["']module["'][^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;

            let match: RegExpExecArray | null;
            // eslint-disable-next-line no-cond-assign
            while ((match = scriptRegex.exec(bodyContent)) !== null) {
                const [, src] = match;
                moduleScriptSrcs.push(src);
            }

            if (moduleScriptSrcs.length === 0) {
                throw new Error(
                    [
                        'oidc-spa: Could not find a <script type="module" src="..."> tag in index.html.',
                        "No worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                        "Please refer to the documentation for more details."
                    ].join(" ")
                );
            }

            if (moduleScriptSrcs.length > 1) {
                throw new Error(
                    [
                        "oidc-spa: Unable to determine a unique client entrypoint from index.html.",
                        `Found multiple <script type=\"module\" src=\"...\"> tags: ${moduleScriptSrcs.join(
                            ", "
                        )}.`,
                        "No worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                        "Please refer to the documentation for more details."
                    ].join(" ")
                );
            }

            const [rawSrc] = moduleScriptSrcs;
            const cleanedSrc = rawSrc.replace(/[?#].*$/, "");

            if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(cleanedSrc)) {
                throw new Error(
                    [
                        "oidc-spa: The client entrypoint in index.html points to an external URL,",
                        `got "${rawSrc}".`,
                        "\nNo worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                        "Please refer to the documentation for more details."
                    ].join(" ")
                );
            }

            const indexDir = path.dirname(indexHtmlPath);

            const absoluteCandidates = (() => {
                const resolvedPath = cleanedSrc.startsWith("/")
                    ? path.join(root, cleanedSrc.replace(/^\//, ""))
                    : path.resolve(indexDir, cleanedSrc);

                const hasExtension = path.extname(resolvedPath) !== "";

                if (hasExtension) {
                    return [resolvedPath];
                }

                const extensions = [".tsx", ".ts", ".jsx", ".js"];

                return extensions.map(ext => `${resolvedPath}${ext}`);
            })();

            const existingCandidate = absoluteCandidates.find(candidate => existsSync(candidate));

            if (!existingCandidate) {
                throw new Error(
                    [
                        "oidc-spa: Could not locate the client entrypoint referenced in index.html.",
                        `Found src="${rawSrc}" and tried: ${absoluteCandidates.join(", ")}.`,
                        "Please ensure the file exists or configure the client entrypoint manually.",
                        "\nNo worries, if the oidc-spa Vite plugin fails you can still configure the client entrypoint manually.",
                        "Please refer to the documentation for more details."
                    ].join(" ")
                );
            }

            return {
                absolutePath: existingCandidate,
                normalizedPath: normalizeAbsolute(existingCandidate),
                watchFiles: [indexHtmlPath, existingCandidate]
            };
        }

        default:
            assert<Equals<typeof projectType, never>>(false);
    }
}
