Vercel turns supported source files in the project's `api/` directory into functions.
Keep only function entry points here; the shared backend code lives in `../server/`.

`index-vercel.ts` exports an object with a standard `fetch(request): Promise<Response>`
method. It calls `../server/handlers/index.ts` with `doServeClient: false`, sharing
the Express and tRPC handlers with local development and self hosting. Vercel manages
incoming requests; this module does not call `listen()` or import `../server/index.ts`.

[`../vercel.json`](../vercel.json) configures the typecheck and frontend build,
publishes `build/client` as static files, and rewrites `/api/*` to this function.
Other page paths fall back to `__spa-fallback.html`; missing assets remain 404s.

The function loads the committed `../.env` as demo defaults. `includeFiles` packages
it with the function, outside the static frontend. Variables configured in Vercel
take precedence over the file. Configure `KV_REST_API_URL` and `KV_REST_API_TOKEN`
for persistent todos: the deployed function cannot use local filesystem storage.

Vercel compiles this function separately from the standalone server bundle. Relative
server imports therefore use explicit filenames and `.js` extensions, such as
`../server/handlers/index.js`. TypeScript resolves them to the `.ts` source files.

See Vercel's [Fetch handler documentation](https://vercel.com/docs/functions/runtimes/node-js)
and [configuration reference](https://vercel.com/docs/project-configuration/vercel-json).
