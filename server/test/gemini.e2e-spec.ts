// Gemini enrichment unit tests. The sandbox has no egress to Google's API, so
// the HTTP surface is exercised against a local mock via GEMINI_BASE_URL —
// the same code path production uses, only the host differs.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  enrichWithGemini,
  geminiConfig,
  numbersIn,
  numbersWithin,
  parseEnrichReply,
} from "../src/assistant/gemini";

describe("assistant/gemini", () => {
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_BASE_URL;
  });

  it("reads config from env and stays disabled without a key", () => {
    expect(geminiConfig()).toBeNull();
    process.env.GEMINI_API_KEY = "k";
    const cfg = geminiConfig();
    expect(cfg).toMatchObject({ key: "k", model: "gemini-3.5-flash-lite" });
    process.env.GEMINI_MODEL = "custom-model";
    process.env.GEMINI_BASE_URL = "http://localhost:9999/";
    expect(geminiConfig()).toMatchObject({ model: "custom-model", baseUrl: "http://localhost:9999" });
  });

  it("extracts and normalises numeric tokens", () => {
    expect([...numbersIn("Kshs 10,094,695,416 across 32 counties (90.9%)")].sort()).toEqual(
      ["10094695416", "32", "90.9"].sort(),
    );
  });

  it("tripwire: numbers must exist in the engine text", async () => {
    expect(await numbersWithin("Nakuru recorded 90.9% in FY2023/24", "Nakuru recorded 90.9% in FY2023/24")).toBe(true);
    expect(await numbersWithin("Nakuru recorded 73.2%", "Nakuru recorded 90.9%")).toBe(false);
    expect(await numbersWithin("no figures at all", "")).toBe(true);
  });

  it("parses clean JSON, fenced JSON and rejects malformed replies", () => {
    expect(parseEnrichReply('{"short":"a","detailed":"b"}')).toEqual({ short: "a", detailed: "b" });
    expect(parseEnrichReply('```json\n{"short":"a","detailed":"b"}\n```')).toEqual({ short: "a", detailed: "b" });
    expect(parseEnrichReply("sorry I cannot")).toBeNull();
    expect(parseEnrichReply('{"short":"","detailed":"b"}')).toBeNull();
    expect(parseEnrichReply(`{"short":"${"x".repeat(2000)}","detailed":"b"}`)).toBeNull();
  });

  describe("enrichWithGemini against a local mock", () => {
    let mock: Server;
    let base: string;
    let reply: (status: number, body: unknown) => void;
    let lastBody = "";

    beforeAll(async () => {
      mock = createServer((req, res) => {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          lastBody = raw;
          reply = (status, body) => {
            res.statusCode = status;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(body));
          };
          mock.emit("handled");
        });
      });
      await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
      base = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => mock.close(() => resolve()));
    });

    const engine = {
      intent: "absorption" as const,
      scope: { county: "Nakuru", level: "county" as const },
      short: "For Nakuru: 90.9% absorption.",
      detailed: "The Controller of Budget reported 90.9% absorption for Nakuru in FY2023/24.",
      points: ["Nakuru: 90.9%"],
      sources: [{ label: "CoB", url: "https://example.com/cob", reportDate: "2024-10-01", lastUpdated: "2025-01-01" }],
      gaps: [] as string[],
      generatedAt: "2026-12-25T00:00:00.000Z",
    };

    const withReply = async (status: number, body: unknown, fn: () => Promise<void>) => {
      process.env.GEMINI_API_KEY = "test-key";
      process.env.GEMINI_BASE_URL = base;
      const handled = new Promise<void>((resolve) => mock.once("handled", resolve));
      const done = fn();
      await handled; // request arrived → reply() is now assigned by the handler
      reply(status, body);
      await done;
    };

    it("returns the model text when the tripwire passes", async () => {
      await withReply(
        200,
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      short: "Nakuru spent 90.9% of its approved budget.",
                      detailed: "According to the Controller of Budget, Nakuru's absorption was 90.9% in FY2023/24 — money moved close to schedule.",
                    }),
                  },
                ],
              },
            },
          ],
        },
        async () => {
          const out = await enrichWithGemini(geminiConfig()!, {
            question: "What does absorption mean for Nakuru?",
            intent: "absorption",
            scope: "Nakuru",
            engine: engine as never,
          });
          expect(out).not.toBeNull();
          expect(out!.short).toContain("90.9%");
        },
      );
      expect(lastBody).toContain("systemInstruction");
      expect(lastBody).toContain("TRUSTED DASHBOARD EXPLANATION");
      expect(lastBody).not.toContain("What does absorption mean for Nakuru?");
    });

    it("discards a reply that invents a number", async () => {
      await withReply(
        200,
        {
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ short: "Nakuru hit 73.2%.", detailed: "Absorption reached 73.2% last year." }) }],
              },
            },
          ],
        },
        async () => {
          const out = await enrichWithGemini(geminiConfig()!, {
            question: "q",
            intent: "absorption",
            scope: "Nakuru",
            engine: engine as never,
          });
          expect(out).toBeNull();
        },
      );
    });

    it("returns null on HTTP errors and malformed payloads", async () => {
      await withReply(403, { error: "bad key" }, async () => {
        expect(await enrichWithGemini(geminiConfig()!, { question: "q", intent: "absorption", scope: "n", engine: engine as never })).toBeNull();
      });
      await withReply(200, { candidates: [] }, async () => {
        expect(await enrichWithGemini(geminiConfig()!, { question: "q", intent: "absorption", scope: "n", engine: engine as never })).toBeNull();
      });
      await withReply(200, { candidates: [{ content: { parts: [{ text: "not json at all" }] } }] }, async () => {
        expect(await enrichWithGemini(geminiConfig()!, { question: "q", intent: "absorption", scope: "n", engine: engine as never })).toBeNull();
      });
    });
  });
});
