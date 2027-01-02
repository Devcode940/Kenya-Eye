module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.e2e-spec.ts"],
  transform: {
    "^.+\\.(t|j)sx?$": [
      "@swc/jest",
      {
        jsc: {
          parser: {
            syntax: "typescript",
            decorators: true,
          },
          transform: {
            legacyDecorator: true,
            decoratorMetadata: true,
          },
          target: "es2022",
        },
        module: {
          type: "commonjs",
        },
      },
    ],
  },
  // NestJS 12 is ESM-only; transform those packages for the CommonJS Jest
  // harness while preserving per-file environment setup and decorator metadata.
  transformIgnorePatterns: ["/node_modules/(?!(@nestjs|file-type|strtok3|token-types|@tokenizer)/)"],
  testTimeout: 120_000,
};
