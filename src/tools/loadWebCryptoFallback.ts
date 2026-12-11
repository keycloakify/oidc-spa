let prLoaded: Promise<void> | undefined = undefined;
let hasLoaded = false;

export function loadWebCryptoFallback(): Promise<void> {
    if (prLoaded !== undefined) {
        return prLoaded;
    }

    if (window.crypto.subtle !== undefined) {
        return Promise.resolve();
    }

    prLoaded = import("../vendor/frontend/crypto").then(({ installWebCryptoFallback }) => {
        hasLoaded = installWebCryptoFallback();
    });

    return prLoaded;
}

export function hasLoadedWebCryptoFallback() {
    return hasLoaded;
}
