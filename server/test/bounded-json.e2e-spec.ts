import { readJsonBounded } from "../src/http/bounded-json";

describe("readJsonBounded", () => {
  it("parses a valid response within the byte limit", async () => {
    const response = new Response(JSON.stringify({ ok: true, count: 3 }));
    await expect(readJsonBounded(response, 128)).resolves.toEqual({ ok: true, count: 3 });
  });

  it("rejects a response whose declared content length exceeds the limit", async () => {
    const response = new Response("{}", {
      headers: { "content-length": "4096" },
    });
    await expect(readJsonBounded(response, 32)).rejects.toThrow(/exceeds the permitted size/i);
  });

  it("rejects an oversized streamed body even when content length is absent", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"payload":"this is too large"}'));
        controller.close();
      },
    });
    const response = new Response(body);
    await expect(readJsonBounded(response, 8)).rejects.toThrow(/exceeds the permitted size/i);
  });

  it("rejects invalid JSON rather than returning an unchecked object", async () => {
    await expect(readJsonBounded(new Response("{invalid"), 64)).rejects.toThrow();
  });

  it("rejects invalid byte limits", async () => {
    await expect(readJsonBounded(new Response("{}"), 0)).rejects.toThrow(/maxBytes/i);
  });
});
