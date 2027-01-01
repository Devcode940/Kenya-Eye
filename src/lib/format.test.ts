import { describe, expect, it } from "vitest";
import { formatKesBillions, formatKesMillions, formatPct, formatTermYears, initials, slugify } from "./format";

describe("money and percentage formatting", () => {
  it("keeps public-debt values in billions with two decimals", () => {
    expect(formatKesBillions(1234.5)).toBe("Kshs 1,234.50B");
    expect(formatKesBillions(null)).toBe("N/A");
  });

  it("scales millions to B and T", () => {
    expect(formatKesMillions(1500)).toBe("Kshs 1.5B");
    expect(formatKesMillions(2_500_000)).toBe("Kshs 2.50T");
    expect(formatKesMillions(undefined)).toBe("N/A");
  });

  it("formats percentages to one decimal", () => {
    expect(formatPct(12.345)).toBe("12.3%");
  });
});

describe("display helpers", () => {
  it("strips honorifics and particles when computing initials", () => {
    expect(initials("Hon. John Kamau Otieno")).toBe("JK");
    expect(initials("Jane van Berg")).toBe("JB");
  });

  it("slugifies county names", () => {
    expect(slugify("Nairobi City County!")).toBe("nairobi-city-county");
  });

  it("shows unverified terms instead of inventing years", () => {
    expect(formatTermYears("2017-08-01", "2022-08-31")).toBe("2017–2022");
    expect(formatTermYears(null, "2022-08-31")).toBe("Dates not verified");
  });
});
