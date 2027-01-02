import { describe, expect, it } from "vitest";
import { CECM_RECORDS } from "./cecm";
import { allCecms, allRepresentatives, getPerson } from "./counties";

describe("CECM lookups", () => {
  it("includes every sourced record without adding them to representatives", () => {
    expect(allCecms()).toHaveLength(CECM_RECORDS.length);
    expect(allRepresentatives().some((p) => p.title.startsWith("CECM"))).toBe(false);
  });

  it("opens a profile for every CECM", () => {
    for (const record of CECM_RECORDS) expect(getPerson(record.id)?.name).toBe(record.name);
  });
});
