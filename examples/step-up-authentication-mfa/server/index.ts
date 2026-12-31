// Entry point for local development and self hosting. Vercel uses api/index-vercel.ts.

import "dotenv/config";
import { serve } from "srvx";
import handlers from "./handlers/index.js";

const apiOnly = process.argv.includes("--api-only");

serve({
    port: apiOnly ? 3001 : 3000,
    fetch: request => handlers.fetch(request, { doServeClient: !apiOnly })
});
