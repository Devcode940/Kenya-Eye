import { isUniqueViolation } from "../src/supporter/unique-violation";

describe("isUniqueViolation", () => {
  it("recognises Postgres/PGlite unique violations by SQLSTATE", () => {
    expect(isUniqueViolation(Object.assign(new Error("duplicate key"), { code: "23505" }))).toBe(true);
  });

  it("recognises SQLite unique constraint failures by message", () => {
    expect(isUniqueViolation(new Error("UNIQUE constraint failed: supporter_subscriptions.mpesa_receipt_number"))).toBe(true);
  });

  it("does not treat connection or SQL errors as receipt races", () => {
    expect(isUniqueViolation(new Error("connection terminated unexpectedly"))).toBe(false);
    expect(isUniqueViolation(Object.assign(new Error("syntax error"), { code: "42601" }))).toBe(false);
    expect(isUniqueViolation("UNIQUE constraint failed")).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
