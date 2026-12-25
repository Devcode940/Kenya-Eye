// Citizen authentication: verifies the caller's Supabase Auth session by
// asking the project's /auth/v1/user endpoint, then attaches the verified
// account to the request. Used as a route guard on every citizen write
// (posts, comments, chat) so attribution comes from the account, never from
// a client-supplied name.
//
//   • SUPABASE_URL / SUPABASE_ANON_KEY missing → 503 (mirrors the admin
//     login's "not configured" behaviour — fail closed, never open).
//   • Missing/invalid/expired bearer token → 401.
//
// Verification is a server-side call to Supabase (5s budget); no JWT secret
// is needed on this side and revocation is respected immediately.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

export interface CitizenUser {
  id: string;
  email: string;
  name: string;
}

export interface CitizenRequest extends Request {
  citizen?: CitizenUser;
}

const VERIFY_TIMEOUT_MS = 5000;

function supabaseConfig(): { url: string; anon: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const anon = process.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anon) return null;
  return { url, anon };
}

function bearerOf(req: Request): string | null {
  // Plain string slicing instead of a regex: CodeQL flags the equivalent
  // /^Bearer\s+(.+)$/i as a potential ReDoS on adversarial headers, and the
  // slice form is unambiguous about the single-space separator.
  const header = req.headers.authorization?.trim();
  if (!header || header.length < 8) return null;
  if (header.slice(0, 7).toLowerCase() !== "bearer ") return null;
  return header.slice(7).trim() || null;
}

/** Verify a Supabase access token; returns the account or null when invalid. */
export async function verifyCitizenToken(token: string): Promise<CitizenUser | null> {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  let res: Response;
  try {
    res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: cfg.anon },
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
  } catch {
    return null; // network/timeout → treated as unverified (401 path)
  }
  if (!res.ok) return null;
  let body: {
    id?: string;
    email?: string;
    user_metadata?: Record<string, string | undefined>;
  };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    return null;
  }
  if (!body?.id) return null;
  const meta = body.user_metadata ?? {};
  const name = (meta.full_name || meta.name || body.email || "").trim() || "Citizen";
  return { id: body.id, email: body.email ?? "", name };
}

@Injectable()
export class CitizenAuthGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!supabaseConfig()) {
      throw new ServiceUnavailableException(
        "Citizen sign-in is not configured — set SUPABASE_URL and SUPABASE_ANON_KEY.",
      );
    }
    const req = ctx.switchToHttp().getRequest<CitizenRequest>();
    const token = bearerOf(req);
    if (!token) throw new UnauthorizedException("sign in with Google to contribute");
    const user = await verifyCitizenToken(token);
    if (!user) throw new UnauthorizedException("sign-in session expired — sign in again to contribute");
    req.citizen = user;
    return true;
  }
}
