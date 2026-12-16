import { assert, type Equals, objectFromEntries, id, isAmong } from "../vendor/server/tsafe";
import type { IncomingMessage } from "node:http";
import type { HonoRequest } from "hono";
import type { FastifyRequest } from "fastify";
import type { ValidateAndGetAccessTokenClaims } from "./types";

const proxyHeaderNames = [
    "Forwarded",
    "X-Forwarded-Proto",
    "X-Forwarded-Host",
    "X-Forwarded-Port",
    "X-Forwarded-Prefix",
    "X-Original-URL",
    "X-Original-URI",
    "X-Rewrite-URL",
    "X-Forwarded-Uri",
    "X-Forwarded-Protocol",
    "X-Url-Scheme",
    "X-Forwarded-Ssl",
    "Front-End-Https"
] as const;

const requestHeaderNames = ["Authorization", "DPoP", ...proxyHeaderNames] as const;

export type AnyRequest =
    | AnyRequest.Unified
    | AnyRequest.RequestLike
    | AnyRequest.NextJsRequestLike
    | AnyRequest.IncomingMessageLike
    | AnyRequest.HonoRequestLike
    | AnyRequest.FastifyRequestLike;

export namespace AnyRequest {
    export type Unified = {
        type: "unified";
        method: string;
        pseudoHeaders: {
            ":scheme": string; // "http" | "https"
            ":authority": string;
            ":path": string;
        };
        headers: Record<"Authorization" | "DPoP", string | undefined> &
            Partial<Record<(typeof proxyHeaderNames)[number], string | undefined>>;
    };

    export type IncomingMessageLike = {
        headers: {
            [key in string]: string | string[] | undefined;
        };
        method?: string;
        url?: string;
        originalUrl?: string;
        socket: Record<string, any>;
    };

    assert<IncomingMessage extends IncomingMessageLike ? true : false>;

    export type RequestLike = {
        url: string;
        method: string;
        headers: {
            get: (name: string) => string | null;
        };
    };

    assert<Request extends RequestLike ? true : false>;

    export type NextJsRequestLike = RequestLike & {
        nextUrl: { basePath: string };
    };

    export type HonoRequestLike = {
        raw: RequestLike;
    };

    assert<HonoRequest extends HonoRequestLike ? true : false>;

    export type FastifyRequestLike = {
        raw: IncomingMessageLike;
    };

    assert<FastifyRequest extends FastifyRequestLike ? true : false>;
}

function isUnified(req: AnyRequest): req is AnyRequest.Unified {
    if ("type" in req && req.type === "unified") {
        assert<Equals<typeof req, AnyRequest.Unified>>;
        return true;
    }
    return false;
}

function isRequest(req: AnyRequest): req is AnyRequest.RequestLike {
    if ("type" in req || "raw" in req || "socket" in req) {
        return false;
    }
    assert<Equals<typeof req, AnyRequest.RequestLike | AnyRequest.NextJsRequestLike>>;
    return true;
}

function isNextJsRequest(req: AnyRequest): req is AnyRequest.NextJsRequestLike {
    return "nextUrl" in req;
}

function isIncomingMessage(req: AnyRequest): req is AnyRequest.IncomingMessageLike {
    if ("socket" in req) {
        assert<Equals<typeof req, AnyRequest.IncomingMessageLike>>;
        return true;
    }

    return false;
}

function isHonoRequest(req: AnyRequest): req is AnyRequest.HonoRequestLike {
    if ("raw" in req && isRequest(req.raw)) {
        //assert<Equals<typeof req, AnyRequest.RequestLike>>;
        return true;
    }
    return false;
}
function isFastifyRequest(req: AnyRequest): req is AnyRequest.FastifyRequestLike {
    if ("raw" in req && isIncomingMessage(req.raw)) {
        //assert<Equals<typeof req, AnyRequest.FastifyRequestLike>>;
        return true;
    }
    return false;
}

function anyRequestToUnified(req: AnyRequest): AnyRequest.Unified {
    if (isUnified(req)) {
        return req;
    }

    if (isRequest(req)) {
        const url = new URL(req.url);

        if (isNextJsRequest(req) && req.nextUrl.basePath === "") {
            // Next removes basePath before constructing Route Handler requests.
            // Its compiler supplies the configured prefix; NextRequests whose
            // nextUrl already has a basePath retain the full URL and need no correction.
            url.pathname = `${process.env.__NEXT_ROUTER_BASEPATH ?? ""}${url.pathname}`;
        }

        return {
            type: "unified",
            method: req.method,
            pseudoHeaders: {
                ":authority": url.host,
                ":path": `${url.pathname}${url.search}`,
                ":scheme": url.protocol.replace(/:$/, "")
            },
            headers: objectFromEntries(
                requestHeaderNames.map(name => [name, req.headers.get(name) ?? undefined])
            )
        };
    }

    if (isIncomingMessage(req)) {
        const getHeaderValue = (name: string) => {
            const value = req.headers[name.toLowerCase()];
            return Array.isArray(value) ? value.join(", ") : value;
        };

        if (req.method === undefined || req.url === undefined) {
            throw new Error(`oidc-spa: Request not ready`);
        }

        return {
            type: "unified",
            method: req.method,
            pseudoHeaders: {
                ":scheme":
                    getHeaderValue(":scheme") || (req.socket.encrypted === true ? "https" : "http"),
                ":authority": getHeaderValue(":authority") || getHeaderValue("host") || "localhost",
                ":path": req.originalUrl ?? req.url
            },
            headers: objectFromEntries(requestHeaderNames.map(name => [name, getHeaderValue(name)]))
        };
    }

    if (isHonoRequest(req) || isFastifyRequest(req)) {
        return anyRequestToUnified(req.raw);
    }

    assert<Equals<typeof req, never>>(
        false,
        [
            "oidc-spa: The request object provided wasn't parsed correctly",
            "this is a bug in oidc-spa, please open an issue about it",
            "https://github.com/keycloakify/oidc-spa"
        ].join(" ")
    );
}

export type RequestAuthContext = RequestAuthContext.Success | RequestAuthContext.Errored;

export namespace RequestAuthContext {
    export type Success = {
        isWellFormed: true;
        accessTokenAndMetadata: ValidateAndGetAccessTokenClaims.Params;
    };

    export type Errored = {
        isWellFormed: false;
        debugErrorMessage: string;
    };
}

const requestAuthContextByRequest_trustProxy = new WeakMap<AnyRequest, RequestAuthContext | undefined>();
const requestAuthContextByRequest_dontTrustProxy = new WeakMap<
    AnyRequest,
    RequestAuthContext | undefined
>();

export function extractRequestAuthContext(params: {
    request: AnyRequest;
    /** Trust proxy headers describing the public origin, original URL, and stripped path prefix. */
    trustProxy: boolean;
}): RequestAuthContext | undefined {
    const { request, trustProxy } = params;

    const requestAuthContextByRequest = trustProxy
        ? requestAuthContextByRequest_trustProxy
        : requestAuthContextByRequest_dontTrustProxy;

    if (requestAuthContextByRequest.has(request)) {
        const requestAuthContext = requestAuthContextByRequest.get(request);
        return requestAuthContext;
    }

    const requestAuthContext = extractRequestAuthContext_nonMemoized(params);

    requestAuthContextByRequest.set(request, requestAuthContext);

    return requestAuthContext;
}

function extractRequestAuthContext_nonMemoized(params: {
    request: AnyRequest;
    trustProxy: boolean;
}): RequestAuthContext | undefined {
    const { request, trustProxy } = params;

    const request_unified = anyRequestToUnified(request);

    if (request_unified.headers.Authorization === undefined) {
        return undefined;
    }

    const match = request_unified.headers.Authorization.trim().match(/^((?:Bearer)|(?:DPoP))\s+(.+)$/);

    if (match === null) {
        return id<RequestAuthContext.Errored>({
            isWellFormed: false,
            debugErrorMessage: "Malformed Authorization header"
        });
    }

    const [, scheme, accessToken] = match;

    if (!isAmong(["Bearer", "DPoP"], scheme)) {
        return id<RequestAuthContext.Errored>({
            isWellFormed: false,
            debugErrorMessage: `Unsupported scheme ${scheme}, expected Bearer or DPoP`
        });
    }

    if (scheme === "Bearer") {
        return id<RequestAuthContext.Success>({
            isWellFormed: true,
            accessTokenAndMetadata: id<ValidateAndGetAccessTokenClaims.Params.Bearer>({
                scheme: "Bearer",
                accessToken,
                rejectIfAccessTokenDPoPBound: true
            })
        });
    }

    assert<Equals<typeof scheme, "DPoP">>;

    if (request_unified.headers.DPoP === undefined) {
        return id<RequestAuthContext.Errored>({
            isWellFormed: false,
            debugErrorMessage: "Scheme DPoP was specified but the DPoP header is missing"
        });
    }

    const expectedHtu = (() => {
        const { pseudoHeaders: ps } = request_unified;

        const url = new URL(`${ps[":scheme"]}://${ps[":authority"]}${ps[":path"]}`);

        if (trustProxy) {
            const { headers } = request_unified;
            const unquote = (value: string) =>
                value
                    .trim()
                    .replace(/^"(.*)"$/, "$1")
                    .replace(/\\(.)/g, "$1");
            const first = (value: string | undefined) =>
                value === undefined ? undefined : unquote(value.split(",")[0]) || undefined;

            // Read the first available proto/host across proxy hops, including quoted values.
            const forwarded: { proto?: string; host?: string } = {};
            for (const match of (headers.Forwarded ?? "").matchAll(
                /(?:^|[;,])\s*([\w-]+)\s*=\s*("(?:\\.|[^"\\])*"|[^;,\s]+)/g
            )) {
                const name = match[1].toLowerCase();
                if (name === "proto" || name === "host") {
                    forwarded[name] ??= unquote(match[2]);
                }
            }

            const proto = [
                forwarded.proto,
                first(headers["X-Forwarded-Proto"]),
                first(headers["X-Forwarded-Protocol"]),
                first(headers["X-Url-Scheme"])
            ]
                .map(value => value?.replace(/:$/, "").toLowerCase())
                .find(value => value === "http" || value === "https");
            const ssl = first(headers["X-Forwarded-Ssl"]) ?? first(headers["Front-End-Https"]);
            if (proto !== undefined) {
                url.protocol = `${proto}:`;
            } else if (ssl !== undefined && /^(on|true|1|https)$/i.test(ssl)) {
                url.protocol = "https:";
            } else if (ssl !== undefined && /^(off|false|0|http)$/i.test(ssl)) {
                url.protocol = "http:";
            }

            let hostHasPort = false;
            for (const host of [forwarded.host, first(headers["X-Forwarded-Host"])]) {
                if (!host || !URL.canParse(`${url.protocol}//${host}`)) continue;
                const origin = new URL(`${url.protocol}//${host}`);
                if (
                    origin.username ||
                    origin.password ||
                    origin.pathname !== "/" ||
                    origin.search ||
                    origin.hash
                )
                    continue;

                // Setting URL.host alone retains the internal port when the public host has none.
                url.hostname = origin.hostname;
                url.port = origin.port;
                hostHasPort = /:\d+$/.test(host);
                break;
            }
            const port = first(headers["X-Forwarded-Port"]);
            if (!hostHasPort && port !== undefined && /^\d+$/.test(port) && Number(port) <= 65535) {
                url.port = port;
            }

            // An original URL/URI is more precise than a stripped-prefix hint.
            for (const name of [
                "X-Original-URL",
                "X-Original-URI",
                "X-Rewrite-URL",
                "X-Forwarded-Uri"
            ] as const) {
                const original = headers[name]?.trim();
                if (!original || !URL.canParse(original, `${url.origin}/`)) continue;
                const originalUrl = new URL(original, `${url.origin}/`);
                if (
                    !/^https?:$/.test(originalUrl.protocol) ||
                    originalUrl.username ||
                    originalUrl.password
                )
                    continue;
                return `${originalUrl.origin}${originalUrl.pathname}`;
            }

            const prefix = (headers["X-Forwarded-Prefix"] ?? "")
                .split(",")
                .map(value => unquote(value).replace(/^\/+|\/+$/g, ""))
                .filter(Boolean)
                .join("/");
            if (prefix && url.pathname !== `/${prefix}` && !url.pathname.startsWith(`/${prefix}/`)) {
                url.pathname = `/${prefix}${url.pathname}`;
            }
        }

        return `${url.origin}${url.pathname}`;
    })();

    return id<RequestAuthContext.Success>({
        isWellFormed: true,
        accessTokenAndMetadata: id<ValidateAndGetAccessTokenClaims.Params.DPoP>({
            scheme: "DPoP",
            accessToken,
            dpopProof: request_unified.headers.DPoP,
            expectedHtu,
            expectedHtm: request_unified.method
        })
    });
}
