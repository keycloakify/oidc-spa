import { isBrowser } from "./isBrowser";

let isLikelyDevServer_cache: boolean | undefined = undefined;

const hasRefreshReg = isBrowser && "$RefreshReg$" in window;

export function getIsLikelyDevServer(): boolean {
    if (isLikelyDevServer_cache !== undefined) {
        return isLikelyDevServer_cache;
    }

    const isLikelyDevServer = (() => {
        if (hasRefreshReg) {
            return true;
        }

        const { protocol, hostname } = window.location;

        if (protocol !== "http:" && protocol !== "https:") {
            return false;
        }

        return (
            hostname === "localhost" ||
            hostname.endsWith(".localhost") ||
            hostname === "[::]" ||
            hostname === "127.0.0.1"
        );
    })();

    isLikelyDevServer_cache = isLikelyDevServer;

    return isLikelyDevServer;
}
