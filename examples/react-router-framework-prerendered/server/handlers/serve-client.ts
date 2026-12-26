import { staticMiddleware } from "srvx/static";

const serveFiles = staticMiddleware({ dir: "build/client" });

export default {
    async fetch(request: Request): Promise<Response> {
        const pathname = new URL(request.url).pathname;
        const response = await serveFiles(request, () => {
            if (
                (request.method !== "GET" && request.method !== "HEAD") ||
                pathname === "/assets" ||
                pathname.startsWith("/assets/")
            ) {
                return new Response(null, { status: 404 });
            }

            const indexRequest = new Request(new URL("/__spa-fallback.html", request.url), {
                method: request.method,
                headers: request.headers
            });
            return serveFiles(indexRequest, () => new Response(null, { status: 404 }));
        });
        response.headers.set(
            "Cache-Control",
            pathname.startsWith("/assets/") && (response.ok || response.status === 304)
                ? "public, max-age=31536000, immutable"
                : "no-cache"
        );
        return response;
    }
};
