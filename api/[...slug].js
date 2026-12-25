// Vercel function: every /api/<path> request lands here and is handled by the
// Nest express listener (global prefix "api" matches the original URL — no
// rewrites, so req.url is preserved). The app is created once per lambda
// instance; migrations and the seeder run inside app.init().
import { getListener } from "../server/dist/vercel";

// First cold start runs the migration ledger + seeder, and assistant answers
// may call Gemini — give the function headroom (hobby allows up to 300s).
export const maxDuration = 60;

export default async function handler(req, res) {
  const listener = await getListener();
  listener(req, res);
}
