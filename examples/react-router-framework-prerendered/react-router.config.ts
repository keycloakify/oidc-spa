import type { Config } from "@react-router/dev/config";

export default {
    ssr: false,
    // Only public pages that render without a user's session can be prerendered.
    prerender: ["/", "/inactivity-logout"]
} satisfies Config;
