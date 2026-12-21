#!/usr/bin/env node
// Generates ADMIN_PASSWORD_HASH (scrypt) + JWT_SECRET for the admin API and writes
// them to the repo-root .env (never committed — .env is git-ignored).
//
// Usage:
//   npm --prefix server run set-admin-password
//   ADMIN_PASSWORD='s3cret!' npm --prefix server run set-admin-password   # non-interactive
import { createInterface } from "node:readline/promises";
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const envPath = join(root, ".env");

async function wantPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = await rl.question("New admin password (min 8 chars): ");
    const b = await rl.question("Repeat it: ");
    if (a !== b) {
      console.error("Passwords do not match.");
      process.exit(1);
    }
    return a;
  } finally {
    rl.close();
  }
}

const password = await wantPassword();
if (!password || password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

// Must match server/src/auth/scrypt.ts: scryptSync(password, salt, 32),
// stored as "scrypt:<salt hex>:<key hex>".
const salt = randomBytes(16);
const key = scryptSync(password, salt, 32);
const hashLine = `ADMIN_PASSWORD_HASH=scrypt:${salt.toString("hex")}:${key.toString("hex")}`;

let env = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const upsert = (content, line) => {
  const keyName = line.split("=")[0];
  const re = new RegExp(`^${keyName}=.*$`, "m");
  return re.test(content) ? content.replace(re, line) : content + (content.endsWith("\n") || content === "" ? "" : "\n") + line + "\n";
};
env = upsert(env, hashLine);
if (!/^JWT_SECRET=.+$/m.test(env)) {
  env = upsert(env, `JWT_SECRET=${randomBytes(48).toString("hex")}`);
}
writeFileSync(envPath, env, { mode: 0o600 });
try {
  chmodSync(envPath, 0o600);
} catch {
  /* best effort on non-POSIX filesystems */
}
console.log(`.env updated: ${envPath}`);
console.log("Restart the API (npm run dev:api) — the admin console sign-in now requires this password.");
