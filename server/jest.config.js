module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.e2e-spec.ts"],
  // The suite seeds an in-memory Postgres (PGlite) — first run compiles WASM, allow time.
  testTimeout: 120_000,
};
