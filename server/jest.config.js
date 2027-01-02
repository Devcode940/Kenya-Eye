module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.e2e-spec.ts"],
  transformIgnorePatterns: [],
  transform: {
    "^.+\\.(t|j)sx?$": [
      "@swc/jest",
      {
        jsc: {
          parser: { syntax: "typescript", decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          target: "es2022",
        },
        module: { type: "commonjs" },
      },
    ],
  },
  // SWC handles TypeScript and Nest decorators without an unlisted ts-jest dependency.
  // The suite seeds an in-memory Postgres (PGlite) — first run compiles WASM, allow time.
  testTimeout: 120_000,
};
