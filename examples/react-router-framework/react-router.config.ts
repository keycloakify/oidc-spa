import type { Config } from "@react-router/dev/config";

export default {
    ssr: false,
    // To prerender public pages, see ../react-router-framework-prerendered.
    // To use server loaders/actions and resource routes, see ../react-router-framework-integrated-api.
    prerender: undefined
} satisfies Config;
