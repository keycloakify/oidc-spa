import todosExpress from './todos-express.js';

export default {
  async fetch(request: Request, options: { doServeClient: boolean }): Promise<Response> {
    const { doServeClient } = options;
    const pathname = new URL(request.url).pathname;

    for (const { fetch, BASE_PATH } of [todosExpress]) {
      if (!pathname.startsWith(`${BASE_PATH}/`)) {
        continue;
      }

      return fetch(request);
    }

    if (doServeClient) {
      const { default: serveClient } = await import('./serve-client.js');
      return serveClient.fetch(request);
    } else {
      return new Response('Not found.', {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
  },
};
