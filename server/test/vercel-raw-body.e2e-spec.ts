import { once } from "node:events";
import { PassThrough } from "node:stream";
import {
  preservePaystackWebhookBody,
  type VercelRequest,
} from "../src/vercel-raw-body";

function request(raw: string, url = "/api/supporter/paystack/webhook"): VercelRequest & PassThrough {
  const req = new PassThrough() as unknown as VercelRequest & PassThrough;
  req.method = "POST";
  req.url = url;
  // Vercel's body helper is lazy. Reading this getter must never be necessary
  // to obtain the signed bytes.
  Object.defineProperty(req, "body", {
    configurable: true,
    get: () => {
      throw new Error("the Vercel body getter was accessed too early");
    },
  });
  req.end(raw);
  return req;
}

describe("Vercel Paystack raw-body preservation", () => {
  it("retains exact bytes without accessing the parsed-body getter", async () => {
    const raw = '{\n  "event": "charge.success",\n  "data": { "reference": "abc" }\n}';
    const req = request(raw);

    await preservePaystackWebhookBody(req);

    expect(req.rawBody?.toString("utf8")).toBe(raw);
    expect(req.body).toEqual({ event: "charge.success", data: { reference: "abc" } });
    expect(req._body).toBe(true);
  });

  it("does not consume unrelated API routes", async () => {
    const req = request("{}", "/api/counties");

    await preservePaystackWebhookBody(req);

    expect(req.rawBody).toBeUndefined();
    req.destroy();
  });

  it("reads a Vercel-restored stream with consumed original flags", async () => {
    const raw = '{\n  "event": "charge.success",\n  "data": { "reference": "restored" }\n}';
    const req = request(raw);
    req.resume();
    await once(req, "end");

    const restored = new PassThrough();
    const restoredOn = restored.on.bind(restored);
    const originalOn = req.on.bind(req);
    const on = (name: string, listener: (...args: never[]) => void) => {
      Reflect.apply(name === "data" || name === "end" ? restoredOn : originalOn, undefined, [name, listener]);
    };
    Object.defineProperty(req, "read", { value: restored.read.bind(restored) });
    Object.defineProperty(req, "on", { value: on });
    Object.defineProperty(req, "addListener", { value: on });
    restored.write(raw);
    restored.end();
    Object.defineProperty(req, "body", {
      configurable: true,
      get: () => {
        throw new Error("the restored body getter was accessed too early");
      },
    });

    await preservePaystackWebhookBody(req);

    expect(req.rawBody?.toString("utf8")).toBe(raw);
    expect(req.body.data.reference).toBe("restored");
  });

  it("fails closed when the stream was already consumed", async () => {
    const req = request("{}");
    req.resume();
    await once(req, "end");

    await expect(preservePaystackWebhookBody(req)).rejects.toThrow("body stream is unavailable");
  });
});
