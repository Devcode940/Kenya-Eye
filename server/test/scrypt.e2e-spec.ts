// Admin password verification must enforce the exact scrypt format produced
// by hashPassword (16-byte salt, 32-byte key). Deriving the key length from
// the stored hash would let a corrupted or tampered hash weaken verification
// to a trivially brute-forceable key.
import { randomBytes, scryptSync } from "node:crypto";
import { hashPassword, verifyPassword } from "../src/auth/scrypt";

describe("admin password scrypt verification", () => {
  it("verifies a hash produced by hashPassword and rejects a wrong password", () => {
    const stored = hashPassword("correct horse battery staple");
    expect(verifyPassword("correct horse battery staple", stored)).toBe(true);
    expect(verifyPassword("wrong password", stored)).toBe(false);
  });

  it("rejects a short-key hash even when the password matches at that length", () => {
    const salt = randomBytes(16);
    const shortKey = scryptSync("admin-password", salt, 1); // 1-byte key
    const stored = `scrypt:${salt.toString("hex")}:${shortKey.toString("hex")}`;
    expect(verifyPassword("admin-password", stored)).toBe(false);
  });

  it("rejects a short salt", () => {
    const salt = randomBytes(4);
    const key = scryptSync("admin-password", salt, 32);
    const stored = `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
    expect(verifyPassword("admin-password", stored)).toBe(false);
  });

  it("rejects malformed stored hashes", () => {
    expect(verifyPassword("x", "")).toBe(false);
    expect(verifyPassword("x", "scrypt:zz:zz")).toBe(false);
    expect(verifyPassword("x", "bcrypt:abcd:efgh")).toBe(false);
    expect(verifyPassword("x", "scrypt::")).toBe(false);
    expect(verifyPassword("x", "scrypt:00:00")).toBe(false);
  });
});
