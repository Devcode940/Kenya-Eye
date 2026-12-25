import type { Express } from "express";

jest.mock("../src/app-factory", () => ({
  createNestApp: jest.fn(),
}));

import { createNestApp } from "../src/app-factory";
import { getListener } from "../src/vercel";

describe("Vercel Nest initialization", () => {
  it("clears a rejected initialization promise and retries on the next request", async () => {
    const handler = (() => undefined) as unknown as Express;
    const failedApp = {
      init: jest.fn().mockRejectedValue(new Error("temporary database startup failure")),
      close: jest.fn().mockResolvedValue(undefined),
      getHttpAdapter: jest.fn(),
    };
    const recoveredApp = {
      init: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getHttpAdapter: jest.fn(() => ({ getInstance: () => handler })),
    };
    const factory = createNestApp as jest.MockedFunction<typeof createNestApp>;
    factory.mockReset();
    factory.mockResolvedValueOnce(failedApp as never).mockResolvedValueOnce(recoveredApp as never);

    await expect(getListener()).rejects.toThrow("temporary database startup failure");
    expect(failedApp.close).toHaveBeenCalledTimes(1);

    await expect(getListener()).resolves.toBe(handler);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(recoveredApp.init).toHaveBeenCalledTimes(1);
  });
});
