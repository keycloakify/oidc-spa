export type ProjectType = "tanstack-start" | "react-router-framework" | "nuxt" | "other";

export type TanstackStartFramework = "react" | "solid";

/** Only meaningful when the project type is "tanstack-start". */
export function getTanstackStartFramework(params: { pluginNames: string[] }): TanstackStartFramework {
    return params.pluginNames.includes("tanstack-solid-start:config") ? "solid" : "react";
}

export function getProjectType(params: { pluginNames: string[] }) {
    const pluginNames = new Set(params.pluginNames);

    if (
        pluginNames.has("tanstack-react-start:config") ||
        pluginNames.has("tanstack-solid-start:config")
    ) {
        return "tanstack-start";
    }

    if (pluginNames.has("react-router/rsc")) {
        throw new Error(
            "oidc-spa: React Router RSC Framework mode is not supported. Use conventional Framework mode with ssr: false or API-only mode."
        );
    }

    if (pluginNames.has("react-router") || pluginNames.has("react-router:virtual-modules")) {
        return "react-router-framework";
    }

    // Nuxt 4.5's builder uses nuxt:environments instead of nuxt:vite-node-server in production.
    // The broader "nuxt:" namespace is not framework-specific: standalone plugins such as
    // @nuxt/ui use it in ordinary Vite applications too.
    if (pluginNames.has("nuxt:vite-node-server") || pluginNames.has("nuxt:environments")) {
        return "nuxt";
    }

    return "other";
}
