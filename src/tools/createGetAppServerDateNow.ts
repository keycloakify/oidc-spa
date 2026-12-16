import { getIsOnline } from "./getIsOnline";

const TIMEOUT_MS = 3_000;
const LOCAL_CLOCK_TOLERANCE_MS = 4_000;
const SAMPLE_DELAY_MS = 1_100;

export async function createGetAppServerDateNow(params: {
    urlToSendHeadRequestTo: string;
}): Promise<(() => number) | undefined> {
    const { urlToSendHeadRequestTo } = params;

    const deadline = performance.now() + TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    async function sample() {
        const start = performance.now();
        if (start >= deadline || controller.signal.aborted) {
            return undefined;
        }

        const response = await fetch(urlToSendHeadRequestTo, {
            method: "HEAD",
            mode: "same-origin",
            credentials: "omit",
            cache: "no-store",
            signal: controller.signal
        });
        const end = performance.now();

        if (!response.ok || end < start || end >= deadline || controller.signal.aborted) {
            return undefined;
        }

        const dateMs = Date.parse(response.headers.get("Date") ?? "");
        const age = response.headers.get("Age") ?? "0";
        const ageMs = Number(age) * 1_000;

        if (!/^\d+$/.test(age.trim()) || !Number.isSafeInteger(dateMs + ageMs)) {
            return undefined;
        }

        // HTTP dates have second precision. Estimate server time at the request midpoint.
        const midpoint = (start + end) / 2;
        const dateOffsetMs = dateMs + 500 + (end - midpoint) - Date.now();

        return { dateMs, ageMs, midpoint, dateOffsetMs };
    }

    try {
        const { isOnline, prOnline } = getIsOnline();

        if (!isOnline) {
            const doContinue = await Promise.race([
                prOnline.then(() => true),
                new Promise<false>(resolve =>
                    controller.signal.addEventListener("abort", () => {
                        resolve(false);
                    })
                )
            ]);

            if (!doContinue) {
                return undefined;
            }
        }

        const first = await sample();

        if (first === undefined) {
            return undefined;
        }

        // Some CDNs preserve the original Date. Others (e.g. Vercel) send a fresh
        // Date even on cache hits. Use the local clock only to choose between them.
        if (first.ageMs === 0 || Math.abs(first.dateOffsetMs) <= LOCAL_CLOCK_TOLERANCE_MS) {
            return clock(first.dateOffsetMs);
        }

        const adjustedOffsetMs = first.dateOffsetMs + first.ageMs;
        if (Math.abs(adjustedOffsetMs) <= LOCAL_CLOCK_TOLERANCE_MS) {
            return clock(adjustedOffsetMs);
        }

        // Neither estimate agrees with the local clock. Wait past the next whole
        // second to see whether Date advances with Age or stays fixed.
        if (performance.now() + SAMPLE_DELAY_MS >= deadline) {
            return undefined;
        }

        await new Promise(resolve => setTimeout(resolve, SAMPLE_DELAY_MS));
        const second = await sample();

        if (second === undefined) {
            return undefined;
        }

        if (second.ageMs === 0) {
            return clock(second.dateOffsetMs);
        }

        const elapsedMs = second.midpoint - first.midpoint;
        // Allow for rounding each header to whole seconds.
        const advanced = (deltaMs: number) => deltaMs > 0 && Math.abs(deltaMs - elapsedMs) < 1_000;

        if (!advanced(second.ageMs - first.ageMs)) {
            return undefined;
        }

        if (second.dateMs === first.dateMs) {
            return clock(second.dateOffsetMs + second.ageMs);
        }

        if (advanced(second.dateMs - first.dateMs)) {
            return clock(second.dateOffsetMs);
        }

        return undefined;
    } catch {
        return undefined;
    } finally {
        clearTimeout(timer);
    }
}

// Advance with wall time so the estimate continues across system sleep.
function clock(offsetMs: number): () => number {
    return () => Date.now() + offsetMs;
}
