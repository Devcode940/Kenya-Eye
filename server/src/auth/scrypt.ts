// Password hashing for the admin API. scrypt from node:crypto — no native deps.
// Format: "scrypt:<salt hex>:<key hex>". Verify with timingSafeEqual.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  const key = scryptSync(password, salt, 32);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, saltHex, keyHex] = stored.split(":");
    if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
    // Enforce the exact format hashPassword produces (16-byte salt, 32-byte
    // key). Deriving the scrypt output length from the stored hash would let
    // a corrupted or tampered hash weaken verification to a trivially
    // brute-forceable key.
    if (!/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{64}$/i.test(keyHex)) return false;
    const expected = Buffer.from(keyHex, "hex");
    const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 32);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** True when the admin API is configured (both env vars set). */
export function adminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD_HASH && process.env.JWT_SECRET);
}
