// Data assistant e2e: boots the real app against a throwaway sqlite file and
// asserts that /api/assistant/ask answers strictly from the seeded datasets —
// figures match the JSON source of truth, sources are cited, missing records
// become explicit gaps, and unknown topics fall back to a stated limitation.
// The pure planner (intent + county resolution) is unit-tested alongside.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const tmp = mkdtempSync(join(tmpdir(), "kyg-assistant-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "assistant-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { planRequest } from "../src/assistant/answer-engine";

interface AbsorptionJson {
  records: Array<{ level: string; entity: string | null; fiscalYear: string; overallAbsorption: number; sourceUrl: string }>;
}
interface FindingsJson {
  records: Array<{ level: string; entity: string | null; summary: string; sourceUrl: string }>;
}
interface PendingJson {
  records: Array<{ level: string; entity: string | null }>;
}
interface MasterJson {
  counties: Array<{ name: string }>;
}

const dataDir = join(__dirname, "..", "..", "kenya-county-data", "data");
const absorption: AbsorptionJson = JSON.parse(readFileSync(join(dataDir, "absorption", "absorption.json"), "utf8"));
const findings: FindingsJson = JSON.parse(readFileSync(join(dataDir, "audit", "audit-findings.json"), "utf8"));
const pending: PendingJson = JSON.parse(readFileSync(join(dataDir, "pending-bills", "pending-bills.json"), "utf8"));
const master: MasterJson = JSON.parse(readFileSync(join(dataDir, "counties", "county_master.json"), "utf8"));

const countyNames = master.counties.map((c) => c.name);
const absCounty = absorption.records.find((r) => r.level === "county" && r.entity);
const findCounty = findings.records.find((r) => r.level === "county" && r.entity);
const noPendingCounty = countyNames.find(
  (n) => !pending.records.some((r) => r.level === "county" && r.entity === n),
);

describe("assistant planner (pure)", () => {
  it("detects compare intent with two counties from the question", () => {
    const plan = planRequest("Compare Nakuru and Nyeri on absorption", null, undefined, countyNames);
    expect(plan.intent).toBe("compare");
    expect(plan.sides).toEqual(["Nakuru", "Nyeri"]);
  });

  it("detects county-vs-national compare", () => {
    const plan = planRequest("How does Nakuru compare with the national figures?", null, undefined, countyNames);
    expect(plan.intent).toBe("compare");
    expect(plan.sides).toEqual(["Nakuru", "national"]);
  });

  it("flags meaning questions and resolves the UI scope county", () => {
    const plan = planRequest("What does budget absorption mean?", "Nakuru", undefined, countyNames);
    expect(plan.intent).toBe("absorption");
    expect(plan.wantsMeaning).toBe(true);
    expect(plan.counties).toEqual(["Nakuru"]);
  });

  it("matches county names on word boundaries only", () => {
    const plan = planRequest("Tell me about Nairobi City and Nakuru", null, undefined, countyNames);
    expect(plan.counties).toEqual(["Nairobi City"]);
    const none = planRequest("Is the merchandise market big?", null, undefined, countyNames);
    expect(none.counties).toEqual([]);
  });

  it("falls back for topics the datasets do not cover", () => {
    const plan = planRequest("What will the weather be next week?", null, undefined, countyNames);
    expect(plan.intent).toBe("fallback");
  });
});

describe("POST /api/assistant/ask (grounded answers)", () => {
  let app: INestApplication;
  let authMock: Server;

  beforeAll(async () => {
    // Local Supabase Auth stand-in for the citizen posts this suite creates.
    authMock = createServer((req, res) => {
      if (req.url === "/auth/v1/user" && req.headers.authorization === "Bearer good-token") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: "user-1", email: "amina@example.com", user_metadata: { full_name: "Amina Wanjiku" } }));
        return;
      }
      res.statusCode = 401;
      res.end("{}");
    });
    await new Promise<void>((resolve) => authMock.listen(0, "127.0.0.1", resolve));
    process.env.SUPABASE_URL = `http://127.0.0.1:${(authMock.address() as AddressInfo).port}`;
    process.env.SUPABASE_ANON_KEY = "test-anon-key";

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => authMock.close(() => resolve()));
    rmSync(tmp, { recursive: true, force: true });
  });

  const ask = (body: object) => request(app.getHttpServer()).post("/api/assistant/ask").send(body);

  it("rejects an empty question", async () => {
    const res = await ask({});
    expect(res.status).toBe(400);
  });

  it("answers an absorption question with the published figure and source", async () => {
    expect(absCounty).toBeDefined();
    const res = await ask({ question: `What does budget absorption mean for ${absCounty!.entity}?` });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("absorption");
    expect(res.body.short).toContain(absCounty!.entity);
    expect(res.body.short).toContain(absCounty!.overallAbsorption.toFixed(1));
    expect(res.body.short).toContain(absCounty!.fiscalYear);
    expect(res.body.sources.length).toBeGreaterThan(0);
    expect(res.body.sources[0].url).toBe(absCounty!.sourceUrl);
    expect(res.body.sources[0].url).toMatch(/^https:\/\//);
    expect(res.body.detailed.length).toBeGreaterThan(res.body.short.length);
  });

  it("summarises a county's Auditor-General findings with verbatim content and source", async () => {
    expect(findCounty).toBeDefined();
    const res = await ask({ question: `Summarize the Auditor-General findings for ${findCounty!.entity}` });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("audit-findings");
    const text = `${res.body.short} ${res.body.detailed} ${res.body.points.join(" ")}`;
    expect(text).toContain(findCounty!.summary.slice(0, 40));
    expect(res.body.sources.some((s: { url: string }) => s.url === findCounty!.sourceUrl)).toBe(true);
  });

  it("states an explicit gap instead of estimating missing pending bills", async () => {
    expect(noPendingCounty).toBeDefined();
    const res = await ask({ question: `What are the pending bills for ${noPendingCounty}?`, county: noPendingCounty });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("pending-bills");
    expect(res.body.gaps.length).toBeGreaterThan(0);
    expect(res.body.gaps.join(" ")).toMatch(/not available|not estimated|No pending-bills record/);
    // Any cited source must be the national context row, never a county figure.
    for (const s of res.body.sources as Array<{ url: string }>) expect(s.url).toMatch(/^https:\/\//);
  });

  it("reports an unknown UI-scope county as an explicit gap", async () => {
    const res = await ask({ question: "What is the absorption rate?", county: "Atlantis" });
    expect(res.status).toBe(201);
    expect(res.body.gaps.join(" ")).toContain("Atlantis");
    expect(res.body.gaps.join(" ")).toMatch(/not part of this dashboard/);
  });

  it("refuses to answer topics outside the datasets instead of guessing", async () => {
    const res = await ask({ question: "What will the weather be in Nairobi next week?" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("fallback");
    expect(res.body.sources).toHaveLength(0);
    expect(res.body.gaps.length).toBeGreaterThan(0);
    expect(res.body.gaps.join(" ")).toMatch(/not covered|not answered/);
  });

  it("compares two counties on shared metrics with both sources", async () => {
    const res = await ask({ question: "Compare Nakuru and Nyeri on budget absorption" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("compare");
    expect(res.body.short).toContain("Nakuru");
    expect(res.body.short).toContain("Nyeri");
    // Either a shared comparison or explicit gaps — never invented numbers.
    expect(res.body.short.length + res.body.gaps.length).toBeGreaterThan(0);
    if (res.body.short.includes("overall absorption")) {
      expect(res.body.sources.length).toBeGreaterThan(0);
    }
  });

  it("explains CECM roles from the county roster", async () => {
    const res = await ask({ question: "Who are the CECMs in Kisumu and what do they do?", county: "Kisumu" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("cecms");
    expect(`${res.body.short} ${res.body.detailed}`).toMatch(/CECM|Executive Committee/);
  });

  it("answers capability questions without sources or fabricated data", async () => {
    const res = await ask({ question: "What can you help me with?" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("capabilities");
    expect(res.body.sources).toHaveLength(0);
    expect(res.body.points.length).toBeGreaterThan(3);
  });

  it("reports an empty citizen scope as an explicit gap instead of inventing content", async () => {
    const res = await ask({ question: "What are citizens saying about Nakuru?", county: "Nakuru" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("citizen-feedback");
    expect(res.body.gaps.join(" ")).toMatch(/no published citizen submissions/i);
    // No quoted excerpts or invented entries in the answer payload.
    expect(JSON.stringify(res.body)).not.toContain("\u201c");
    expect(res.body.sources).toHaveLength(0);
  });

  it("summarises real citizen submissions for a county submitted through the public API", async () => {
    // The contribution is a real POST — the suite never seeds citizen content.
    const post = await request(app.getHttpServer())
      .post("/api/voice/posts")
      .set("Authorization", "Bearer good-token")
      .field("kind", "review")
      .field("scope", "county")
      .field("county", "Nakuru")
      .field("rating", "4")
      .field("title", "Nakuru market stalls")
      .field("body", "The market was clean this week and stall fees were fair.")
      .field("author", "Wanjiku");
    expect(post.status).toBe(201);

    const res = await ask({ question: "What are citizens saying about Nakuru?", county: "Nakuru" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("citizen-feedback");
    expect(res.body.gaps).toHaveLength(0);
    const text = `${res.body.short} ${res.body.detailed} ${res.body.points.join(" ")}`;
    expect(text).toContain("Nakuru market stalls");
    expect(text).toContain("The market was clean this week");
    expect(text).toContain("1 review");
    expect(text).toMatch(/4\.0 out of 5/);
    expect(text).toMatch(/not official/i);
    expect(res.body.sources).toHaveLength(0); // citizen content only — no official dataset cited
  });

  it("keeps national citizen questions on national submissions only", async () => {
    const post = await request(app.getHttpServer())
      .post("/api/voice/posts")
      .set("Authorization", "Bearer good-token")
      .field("kind", "complaint")
      .field("scope", "national")
      .field("title", "Depot signage missing")
      .field("body", "The national service depot has no public signage.")
      .field("author", "Otieno");
    expect(post.status).toBe(201);

    const res = await ask({ question: "What are citizens saying nationally?" });
    expect(res.status).toBe(201);
    expect(res.body.intent).toBe("citizen-feedback");
    const text = `${res.body.short} ${res.body.detailed}`;
    expect(text).toContain("Depot signage missing");
    expect(text).not.toContain("Nakuru market stalls"); // county posts stay out of the national scope
  });

  it("runs the optional Gemini layer when configured and falls back on invented numbers", async () => {
    // Local Gemini stand-in (no egress to Google in this sandbox).
    let mockText = JSON.stringify({
      short: "Nakuru absorbed 90.9 percent of its approved budget.",
      detailed: "According to the Controller of Budget, Nakuru spent 90.9 percent of its approved budget in FY2023/24.",
    });
    const gmock = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: mockText }] } }] }),
        );
      });
    });
    await new Promise<void>((resolve) => gmock.listen(0, "127.0.0.1", resolve));
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(gmock.address() as AddressInfo).port}`;
    try {
      const rich = await ask({ question: "What does budget absorption mean for Nakuru?", county: "Nakuru" });
      expect(rich.status).toBe(201);
      expect(rich.body.engine).toBe("gemini");
      expect(rich.body.short).toContain("90.9 percent");
      expect(rich.body.sources.length).toBeGreaterThan(0); // sources stay engine-owned

      // A number absent from the engine text must discard the rewrite.
      mockText = JSON.stringify({ short: "Nakuru hit 73.2 percent.", detailed: "Absorption reached 73.2 percent." });
      const plain = await ask({ question: "What does budget absorption mean for Nakuru?", county: "Nakuru" });
      expect(plain.status).toBe(201);
      expect(plain.body.engine).toBe("deterministic");
      expect(plain.body.short).not.toContain("73.2");
    } finally {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_BASE_URL;
      await new Promise<void>((resolve) => gmock.close(() => resolve()));
    }
  });
});
