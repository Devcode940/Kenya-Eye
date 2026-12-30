module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.e2e-spec.ts"],
  transform: {
    "^.+\\.tsx?$": ["ts-jest", {
      tsconfig: {
        module: "CommonJS",
        moduleResolution: "node",
      },
    }],
    "^.+\\.js$": ["ts-jest", {
      tsconfig: {
        allowJs: true,
        module: "CommonJS",
        moduleResolution: "node",
      },
    }],
  },
  // NestJS 12 publishes ESM. Transform only its packages to CommonJS for the
  // existing CommonJS e2e suite, preserving per-file env setup before imports.
  transformIgnorePatterns: ["/node_modules/(?!@nestjs/)"],
  // The suite seeds an in-memory Postgres (PGlite) — first run compiles WASM, allow time.
  testTimeout: 120_000,
};
