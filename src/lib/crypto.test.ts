// Whistleblower hybrid-encryption lifecycle. The module keeps the private key in
// memory only, so each test starts from a clean in-memory store and a stubbed
// localStorage (the store layer reads and writes it).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function installLocalStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  });
}

async function load() {
  vi.resetModules();
  return import("./crypto");
}

beforeEach(() => {
  installLocalStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("whistleblower encryption", () => {
  it("decrypts a report encrypted to the admin key while its private key is in memory", async () => {
    const c = await load();
    await c.ensureAdminKeypair();
    const env = await c.encryptReport("ghost workers in Kisumu");
    await expect(c.decryptEnvelope(env)).resolves.toBe("ghost workers in Kisumu");
  });

  it("round-trips the private key through PEM export and import", async () => {
    const c = await load();
    await c.ensureAdminKeypair();
    const env = await c.encryptReport("tender irregularity");
    const pem = await c.exportPrivateKeyPem();

    // A reloaded page has the public key in storage but no private key in memory.
    const reloaded = await load();
    await reloaded.ensureAdminKeypair();
    expect(reloaded.hasPrivateKeyInMemory()).toBe(false);
    await expect(reloaded.decryptEnvelope(env)).rejects.toThrow(/No private key in memory/);

    await reloaded.importPrivateKeyFromText(pem);
    expect(reloaded.hasPrivateKeyInMemory()).toBe(true);
    await expect(reloaded.decryptEnvelope(env)).resolves.toBe("tender irregularity");
  });

  it("refuses to export a private key that is not in memory", async () => {
    const c = await load();
    await c.ensureAdminKeypair();
    const reloaded = await load();
    await reloaded.ensureAdminKeypair();
    await expect(reloaded.exportPrivateKeyPem()).rejects.toThrow(/not in memory/);
  });
});

describe("private key backup tracking", () => {
  it("is not backed up until the specific fingerprint is marked", async () => {
    const c = await load();
    const { fingerprint } = await c.ensureAdminKeypair();
    expect(c.isAdminKeyBackedUp(fingerprint)).toBe(false);
    c.markAdminKeyBackedUp(fingerprint);
    expect(c.isAdminKeyBackedUp(fingerprint)).toBe(true);
    expect(c.isAdminKeyBackedUp("SOME-OTHER-FINGERPRINT")).toBe(false);
    expect(c.isAdminKeyBackedUp(null)).toBe(false);
  });

  it("rotation issues a new key, clears the backup mark, and leaves old reports unreadable", async () => {
    const c = await load();
    const first = await c.ensureAdminKeypair();
    c.markAdminKeyBackedUp(first.fingerprint);
    const oldEnvelope = await c.encryptReport("report sent before rotation");

    const rotated = await c.rotateAdminKeypair();
    expect(rotated.fingerprint).not.toBe(first.fingerprint);
    expect(c.isAdminKeyBackedUp(rotated.fingerprint)).toBe(false);
    expect(c.isAdminKeyBackedUp(first.fingerprint)).toBe(false);
    await expect(c.decryptEnvelope(oldEnvelope)).rejects.toThrow();
  });
});
