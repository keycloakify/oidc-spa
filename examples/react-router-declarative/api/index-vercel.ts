import { config } from "dotenv";
import handlers from "../server/handlers/index.js";

// Load the committed demo defaults, preserving values configured in Vercel.
config({ path: new URL("../.env", import.meta.url), override: false, quiet: true });

export default {
    async fetch(request: Request): Promise<Response> {
        return handlers.fetch(request, { doServeClient: false });
    }
};
