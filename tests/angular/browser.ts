import { workerData } from "node:worker_threads";

export const location = new URL("https://app.test/base/");
const history = { pushState() {}, replaceState() {} };
export const document = {
    getElementById: () => null,
    querySelector: () => ({ getAttribute: () => "/" }),
    cookie: ""
};

// The adapter evaluates isBrowser at import time.
if (!workerData?.ssr) {
    Object.assign(globalThis, {
        window: Object.assign(new EventTarget(), {
            location,
            history,
            document,
            setTimeout,
            clearTimeout
        }),
        location,
        history,
        document
    });
}
