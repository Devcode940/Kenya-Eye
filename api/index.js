// Vercel function: bare /api requests (e.g. /api/health) reuse the same Nest
// express listener as api/[...slug].js. One app per lambda instance.
import { getListener } from "../server/dist/vercel";

// First cold start runs the migration ledger + seeder, and assistant answers
// may call Gemini — give the function headroom (hobby allows up to 300s).
export const maxDuration = 60;

export default async function handler(req, res) {
  const listener = await getListener();
  listener(req, res);
}
