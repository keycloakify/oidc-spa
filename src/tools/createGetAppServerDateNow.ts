import { getIsOnline } from "./getIsOnline";

export async function createGetAppServerDateNow(params: {
    urlToSendHeadRequestTo: string;
}): Promise<(() => number) | undefined> {
    const { urlToSendHeadRequestTo } = params;

    const { isOnline, prOnline } = getIsOnline();

    if (!isOnline) {
        await prOnline;
    }

    const TIMEOUT_MS = 3_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
        const requestStartedAt = performance.now();
        const response = await fetch(urlToSendHeadRequestTo, {
            method: "HEAD",
            mode: "same-origin",
            credentials: "omit",
            cache: "no-store",
            signal: controller.signal
        });
        const responseReceivedAt = performance.now();
        const roundTripMs = responseReceivedAt - requestStartedAt;

        if (!response.ok || roundTripMs < 0 || roundTripMs > TIMEOUT_MS) {
            return undefined;
        }

        const dateHeader = response.headers.get("Date");

        if (dateHeader === null) {
            return undefined;
        }

        const date = Date.parse(dateHeader);
        const ageHeader = response.headers.get("Age");

        if (!Number.isFinite(date) || (ageHeader !== null && !/^\d+$/.test(ageHeader.trim()))) {
            return undefined;
        }

        const ageMs = ageHeader === null ? 0 : Number(ageHeader) * 1_000;

        if (!Number.isSafeInteger(date + ageMs)) {
            return undefined;
        }

        // HTTP dates have second precision. Estimate server time at the request midpoint,
        // then advance with the monotonic clock so local clock corrections don't affect it.
        const serverTimeAtMidpoint = date + ageMs + 500;
        const midpoint = (requestStartedAt + responseReceivedAt) / 2;

        return () => serverTimeAtMidpoint + performance.now() - midpoint;
    } catch {
        return undefined;
    } finally {
        clearTimeout(timer);
    }
}
