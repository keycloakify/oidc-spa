import { config } from "dotenv";
import { fetch } from "../build/server/index.js";

// Load the committed demo defaults, preserving values configured in Vercel.
config({ path: new URL("../.env", import.meta.url), override: false, quiet: true });

export default { fetch };
