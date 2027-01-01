// Citizen authentication verifies Firebase ID tokens for the native apps and
// retains Supabase verification for the existing web client. The verified
// account is attached to the request so attribution never comes from a
// client-supplied name.
//
// Firebase can be configured with FIREBASE_SERVICE_ACCOUNT (a JSON service
// account) or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY.
// Supabase remains available through SUPABASE_URL + SUPABASE_ANON_KEY. If
// neither provider is configured, citizen writes fail closed with 503.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import type { Request } from "express";

export interface CitizenUser {
  id: string;
  email: string;
  name: string;
}

export interface CitizenRequest extends Request {
  citizen?: CitizenUser;
}

interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export class CitizenAuthConfigurationError extends Error {}

const VERIFY_TIMEOUT_MS = 5000;
const FIREBASE_APP_NAME = "kenya-eye-citizen-auth";

function configurationError(message: string): CitizenAuthConfigurationError {
  return new CitizenAuthConfigurationError(message);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw configurationError(`Firebase service account is missing ${field}.`);
  }
  return value.trim();
}

function parseFirebaseServiceAccount(raw: string): FirebaseServiceAccount {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw configurationError("FIREBASE_SERVICE_ACCOUNT must contain valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw configurationError("FIREBASE_SERVICE_ACCOUNT must be a JSON object.");
  }
  const account = value as Record<string, unknown>;
  return {
    projectId: requiredString(account.project_id, "project_id"),
    clientEmail: requiredString(account.client_email, "client_email"),
    privateKey: requiredString(account.private_key, "private_key"),
  };
}

/** Read Firebase configuration without ever logging credentials. */
function firebaseServiceAccount(): FirebaseServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (raw) return parseFirebaseServiceAccount(raw);

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() ?? "";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() ?? "";
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim() ?? "";
  if (!projectId && !clientEmail && !privateKey) return null;
  if (!projectId || !clientEmail || !privateKey) {
    throw configurationError(
      "Firebase citizen auth requires FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY, or FIREBASE_SERVICE_ACCOUNT.",
    );
  }
  return {
    projectId,
    clientEmail,
    privateKey: privateKey.replace(/\\n/g, "\n"),
  };
}

function supabaseConfig(): { url: string; anon: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const anon = process.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anon) return null;
  return { url, anon };
}

export function bearerOf(req: Request): string | null {
  // Plain string slicing instead of a regex: CodeQL flags the equivalent
  // /^Bearer\s+(.+)$/i as a potential ReDoS on adversarial headers, and the
  // slice form is unambiguous about the single-space separator.
  const header = req.headers.authorization?.trim();
  if (!header || header.length < 8) return null;
  if (header.slice(0, 7).toLowerCase() !== "bearer ") return null;
  return header.slice(7).trim() || null;
}

function firebaseAuth(account: FirebaseServiceAccount) {
  // A named app avoids interfering with any other Firebase Admin app in the
  // process. The application is initialized lazily, only when it is used.
  const app =
    getApps().find((candidate) => candidate.name === FIREBASE_APP_NAME) ??
    initializeApp(
      {
        credential: cert({
          projectId: account.projectId,
          clientEmail: account.clientEmail,
          privateKey: account.privateKey,
        }),
      },
      FIREBASE_APP_NAME,
    );
  return getAuth(app);
}

/** Verify a Firebase ID token; returns null for an invalid or expired token. */
async function verifyFirebaseCitizenToken(
  token: string,
  account: FirebaseServiceAccount,
): Promise<CitizenUser | null> {
  let auth: ReturnType<typeof getAuth>;
  try {
    auth = firebaseAuth(account);
  } catch {
    throw configurationError("Firebase Admin could not be initialized with the supplied service account.");
  }
  try {
    const checkRevoked = process.env.FIREBASE_CHECK_REVOKED === "true";
    const decoded = await auth.verifyIdToken(token, checkRevoked);
    const email = typeof decoded.email === "string" ? decoded.email : "";
    const name = (decoded.name || email.split("@")[0] || "Citizen").trim() || "Citizen";
    return { id: decoded.uid, email, name };
  } catch {
    // Firebase signature, audience, issuer, expiry, and optional revocation
    // failures all follow the same fail-closed 401 path.
    return null;
  }
}

/** Verify a legacy Supabase access token for the existing web workflow. */
async function verifySupabaseCitizenToken(token: string): Promise<CitizenUser | null> {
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

/**
 * True when the token's (unverified) payload claims a Firebase issuer. This
 * only routes verification — it never grants access: the selected provider
 * still fully verifies signature, issuer, audience, and expiry.
 */
function claimsFirebaseIssuer(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { iss?: unknown };
    return typeof payload.iss === "string" && payload.iss.startsWith("https://securetoken.google.com/");
  } catch {
    return false;
  }
}

/**
 * Verify a bearer token with the provider that issued it. Firebase tokens
 * are verified only by Firebase Admin: a Firebase token that fails
 * verification (expired, revoked, wrong audience) fails closed here and is
 * never re-evaluated by Supabase. Only non-Firebase tokens (the web client's
 * Supabase tokens) fall through to the legacy verifier. Configuration
 * errors are deliberately not swallowed: the guard turns them into a clear
 * 503 response.
 */
export async function verifyCitizenToken(token: string): Promise<CitizenUser | null> {
  const firebase = firebaseServiceAccount();
  if (firebase) {
    const user = await verifyFirebaseCitizenToken(token, firebase);
    if (user) return user;
    if (claimsFirebaseIssuer(token)) return null;
  }
  return verifySupabaseCitizenToken(token);
}

@Injectable()
export class CitizenAuthGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    let firebaseConfigured: boolean;
    try {
      firebaseConfigured = firebaseServiceAccount() !== null;
    } catch (error) {
      throw new ServiceUnavailableException(
        error instanceof Error ? error.message : "Citizen authentication is not configured.",
      );
    }
    if (!firebaseConfigured && !supabaseConfig()) {
      throw new ServiceUnavailableException(
        "Citizen sign-in is not configured — configure Firebase service-account credentials or SUPABASE_URL and SUPABASE_ANON_KEY.",
      );
    }
    const req = ctx.switchToHttp().getRequest<CitizenRequest>();
    // An optional identity guard may already have verified this request (for
    // example, the public AI route with a supporter token). Never verify twice.
    if (req.citizen?.id) return true;
    const token = bearerOf(req);
    if (!token) throw new UnauthorizedException("sign in with Google to contribute");
    let user: CitizenUser | null;
    try {
      user = await verifyCitizenToken(token);
    } catch (error) {
      if (error instanceof CitizenAuthConfigurationError) {
        throw new ServiceUnavailableException(error.message);
      }
      throw error;
    }
    if (!user) throw new UnauthorizedException("sign-in session expired — sign in again to contribute");
    req.citizen = user;
    return true;
  }
}
