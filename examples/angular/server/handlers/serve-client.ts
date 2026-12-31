import { staticMiddleware } from 'srvx/static';

// Angular emits hashed JS/CSS bundles at the client root.
const hashedBundlePath = /\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;
const serveFiles = staticMiddleware({ dir: 'dist/client' });

export default {
  async fetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    const response = await serveFiles(request, () => {
      if (
        (request.method !== 'GET' && request.method !== 'HEAD') ||
        hashedBundlePath.test(pathname) ||
        pathname === '/assets' ||
        pathname.startsWith('/assets/')
      ) {
        return new Response(null, { status: 404 });
      }

      const indexRequest = new Request(new URL('/index.html', request.url), {
        method: request.method,
        headers: request.headers,
      });
      return serveFiles(indexRequest, () => new Response(null, { status: 404 }));
    });
    response.headers.set(
      'Cache-Control',
      (pathname.startsWith('/assets/') || hashedBundlePath.test(pathname)) &&
        (response.ok || response.status === 304)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache'
    );
    return response;
  },
};
