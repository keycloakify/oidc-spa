/**
 * Estimates `serverClock - clientClock` (in milliseconds) from the `Date` and `Age`
 * headers of an HTTP response.
 *
 * Returns `undefined` when the headers can't be used.
 * Returns `0` when the measured skew is within the measurement uncertainty, so that
 * probe noise is never added on top of a clock that was already accurate enough.
 */
export function computeServerClockOffset(params: {
    dateHeaderValue: string | null;
    ageHeaderValue: string | null;
    /** `Date.now()` right before the request was sent. */
    requestSentAt: number;
    /** `Date.now()` right after the response headers were received. */
    responseReceivedAt: number;
}): number | undefined {
    const { dateHeaderValue, ageHeaderValue, requestSentAt, responseReceivedAt } = params;

    if (dateHeaderValue === null) {
        return undefined;
    }

    const date = Date.parse(dateHeaderValue);

    if (Number.isNaN(date)) {
        return undefined;
    }

    // NOTE: When a response is served from a shared cache (CDN), `Date` is the time the
    // origin generated it and `Age` is the number of seconds it has spent in caches since.
    // See RFC 9111 section 5.1.
    const age_ms = (() => {
        if (ageHeaderValue === null) {
            return 0;
        }

        const trimmed = ageHeaderValue.trim();

        if (!/^\d+$/.test(trimmed)) {
            return 0;
        }

        return parseInt(trimmed, 10) * 1_000;
    })();

    // NOTE: `Date` (and `Age`) have a one second resolution and are truncated, so the actual
    // server time lies in [date + age, date + age + 1000). We use the middle of that range.
    const serverTime = date + age_ms + 500;

    // NOTE: We assume the server time was read halfway through the round trip.
    const clientTime = (requestSentAt + responseReceivedAt) / 2;

    const offset = serverTime - clientTime;

    const uncertainty = 500 + (responseReceivedAt - requestSentAt) / 2;

    if (Math.abs(offset) <= uncertainty) {
        return 0;
    }

    return offset;
}
