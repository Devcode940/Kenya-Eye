// Offline tests for the CBK snapshot fetcher. A local HTTP server stands in for CBK,
// so no network access is needed. Run: node --test kenya-county-data/ingestion/cbk/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAGES, missingMarkers, sha256, snapshotAll, fetchPage } from "./fetch_cbk_snapshots.mjs";

const GOOD = {
  "/public-debt/": "<html><table><tr><th>Domestic Debt</th><th>External Debt</th><th>Total</th></tr></table></html>",
  "/exchange-rates/": "<html><h3>Daily KES Exchange Rates</h3><th>Exchange Rate</th></html>",
};

function serve(routes) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const body = routes[req.url];
      if (body === undefined) {
        res.writeHead(404).end("not found");
      } else {
        res.writeHead(200, { "content-type": "text/html" }).end(body);
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("a page missing its expected markers is rejected", () => {
  const debt = PAGES.find((p) => p.id === "public-debt");
  assert.deepEqual(missingMarkers(debt, GOOD["/public-debt/"]), []);
  assert.deepEqual(missingMarkers(debt, "<html>maintenance</html>"), ["Domestic Debt", "External Debt", "Total"]);
});

test("sha256 is the hex digest of the exact stored bytes", () => {
  assert.equal(sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("snapshots every page and records checksums in the manifest", async () => {
  const server = await serve(GOOD);
  const out = mkdtempSync(join(tmpdir(), "cbk-snap-"));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const manifest = await snapshotAll({ origin, outDir: out, now: () => new Date("2027-01-01T00:00:00Z") });
    assert.equal(manifest.pages.length, PAGES.length);
    for (const entry of manifest.pages) {
      const stored = readFileSync(join(out, entry.file), "utf8");
      assert.equal(stored, GOOD[new URL(entry.url).pathname]);
      assert.equal(entry.sha256, sha256(stored));
    }
  } finally {
    server.close();
    rmSync(out, { recursive: true, force: true });
  }
});

test("an HTTP error fails the run and writes no partial manifest", async () => {
  const server = await serve({ "/public-debt/": GOOD["/public-debt/"] }); // exchange-rates → 404
  const out = mkdtempSync(join(tmpdir(), "cbk-snap-"));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    await assert.rejects(snapshotAll({ origin, outDir: out }), /exchange-rates: HTTP 404/);
    assert.equal(existsManifest(out), false);
  } finally {
    server.close();
    rmSync(out, { recursive: true, force: true });
  }
});

test("a page that no longer has the expected table is refused", async () => {
  const server = await serve({ "/public-debt/": "<html>new layout</html>", "/exchange-rates/": GOOD["/exchange-rates/"] });
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    await assert.rejects(fetchPage(origin, PAGES[0]), /lacks expected markers/);
  } finally {
    server.close();
  }
});

function existsManifest(dir) {
  try {
    readFileSync(join(dir, "manifest.json"));
    return true;
  } catch {
    return false;
  }
}
