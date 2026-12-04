import type { Config } from "@react-router/dev/config";

export default {
    // Experimental: static frontend with runtime server loaders, actions and resource routes.
    // See ../react-router-framework for the reference SPA with a separate API.
    ssr: "unstable_api-only",
    // To combine this setup with prerendering, see ../react-router-framework-prerendered.
    prerender: undefined
} satisfies Config;
