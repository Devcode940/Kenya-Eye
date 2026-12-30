// Observability: structured JSON logs (log-injection hardened), Prometheus metrics,
// and W3C trace-context propagation.
//
// - Logs: one JSON object per line on stdout/stderr — {"ts","level","msg",...fields}.
//   Pathnames are still control-char-escaped and truncated before logging (the
//   GHSA-36xv-jgw5-4q75 mitigation stays in force on our @nestjs/core v10 line).
//   Set KYG_LOG_FORMAT=text for the legacy human-readable access lines.
// - Metrics: prom-client registry with process defaults + HTTP request counters,
//   exposed at GET /api/metrics. Optionally protect it with KYG_METRICS_TOKEN
//   (Bearer). Health/metrics probes are excluded from both logs and counters.
// - Tracing: incoming `traceparent` is parsed and honored; otherwise a fresh
//   trace/span id is generated. Every log line carries trace_id/span_id and the
//   response echoes x-request-id, so logs are directly correlatable with an
//   OTel collector (W3C) without changing application code.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { collectDefaultMetrics, Counter, Histogram, register } from "prom-client";
import type { LoggerService } from "@nestjs/common";

/* ------------------------------------------------------------------ config */

const logFormat = (): string => (process.env.KYG_LOG_FORMAT ?? "json").toLowerCase();

/* -------------------------------------------------- trace context (W3C) */

export interface TraceContext {
  traceId: string;
  spanId: string;
  sampled: boolean;
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** Parse a W3C `traceparent` header. Returns null when absent or malformed. */
export function parseTraceparent(header?: string): TraceContext | null {
  if (!header) return null;
  const m = TRACEPARENT_RE.exec(header.trim().toLowerCase());
  if (!m || m[1] === "0".repeat(32)) return null; // all-zero trace id is invalid
  return { traceId: m[1], spanId: m[2], sampled: (parseInt(m[3], 16) & 0x01) === 1 };
}

export function newTraceContext(): TraceContext {
  return {
    traceId: randomBytes(16).toString("hex"),
    spanId: randomBytes(8).toString("hex"),
    sampled: true,
  };
}

const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;

function incomingRequestId(header?: string): string | null {
  if (!header) return null;
  const v = header.trim();
  return REQUEST_ID_RE.test(v) ? v : null;
}

declare module "express-serve-static-core" {
  interface Request {
    trace?: TraceContext;
    requestId?: string;
  }
}

/** Propagate/establish trace context and echo a correlation id on every response. */
export function traceContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  req.trace = parseTraceparent(req.headers["traceparent"] as string | undefined) ?? newTraceContext();
  req.requestId = incomingRequestId(req.headers["x-request-id"] as string | undefined) ?? randomBytes(8).toString("hex");
  res.setHeader("x-request-id", req.requestId);
  next();
}

/* ------------------------------------------------------ structured logger */

type Level = "debug" | "info" | "warn" | "error";

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Emit one structured log line (JSON by default; KYG_LOG_FORMAT=text for plain). */
export function writeLog(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  if (logFormat() === "text") {
    const rest = Object.keys(fields).length ? ` ${safeJson(fields)}` : "";
    const line = `[${level}] ${msg}${rest}`;
    if (level === "error") console.error(line);
    else console.log(line);
    return;
  }
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

function flattenArgs(args: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const a of args) {
    if (typeof a === "string") out.ctx = a;
    else if (a instanceof Error) out.stack = a.stack;
    else if (a && typeof a === "object") Object.assign(out, a as Record<string, unknown>);
  }
  return out;
}

function asMessage(message: unknown): string {
  if (typeof message === "string") return message;
  if (message instanceof Error) return message.message;
  return safeJson(message);
}

/** Nest LoggerService that writes JSON lines (or text when KYG_LOG_FORMAT=text). */
export class JsonLogger implements LoggerService {
  log(message: unknown, ...rest: unknown[]): void {
    writeLog("info", asMessage(message), flattenArgs(rest));
  }
  error(message: unknown, ...rest: unknown[]): void {
    writeLog("error", asMessage(message), flattenArgs(rest));
  }
  warn(message: unknown, ...rest: unknown[]): void {
    writeLog("warn", asMessage(message), flattenArgs(rest));
  }
  debug(message: unknown, ...rest: unknown[]): void {
    writeLog("debug", asMessage(message), flattenArgs(rest));
  }
  verbose(message: unknown, ...rest: unknown[]): void {
    writeLog("debug", asMessage(message), flattenArgs(rest));
  }
}

/* --------------------------------------------------------------- metrics */

export const httpRequestsTotal = new Counter({
  name: "http_requests_total",
  help: "Total HTTP requests handled, by method, matched route pattern and status code.",
  labelNames: ["method", "route", "status"] as const,
});

export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds, by method and matched route pattern.",
  labelNames: ["method", "route"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});

let metricsInitialized = false;

/** Register process/event-loop/GC collectors once per process. */
export function initMetrics(): void {
  if (metricsInitialized) return;
  collectDefaultMetrics({ register });
  metricsInitialized = true;
}

/**
 * Route pattern for metric labels — never the raw URL: controllers contribute
 * their pattern (e.g. /api/counties/:code), and unmatched traffic collapses to
 * a single label so scanners cannot explode cardinality.
 */
function routePattern(req: Request): string {
  const route = (req as { route?: { path?: unknown } }).route?.path;
  if (typeof route === "string") {
    const base = req.baseUrl ?? "";
    return base + route || "/";
  }
  return "unmatched";
}

function sanitizePath(url: string): string {
  const pathname = url.split("?", 1)[0]; // never log query strings (PII: search terms, tickets)
  return pathname
    .replace(/\p{Cc}/gu, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
    .slice(0, 300);
}

/**
 * Access log + HTTP metrics on response finish. Uptime/scrape probes
 * (/api/health, /api/metrics) are excluded from both.
 */
export function accessLogMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  // Nest mounts middleware per route path, which strips req.url down to "/" —
  // originalUrl always carries the full request path (with query, stripped below).
  const safePath = sanitizePath(req.originalUrl ?? "/");
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const probe = safePath === "/api/health" || safePath === "/api/metrics";
    if (probe) return;

    const route = routePattern(req);
    if (metricsInitialized) {
      httpRequestsTotal.inc({ method: req.method, route, status: String(res.statusCode) });
      httpRequestDuration.observe({ method: req.method, route }, ms / 1000);
    }

    if (logFormat() === "text") {
      console.log(`${req.method} ${safePath} -> ${res.statusCode} ${ms.toFixed(1)}ms`);
      return;
    }
    writeLog("info", "http", {
      event: "http",
      trace_id: req.trace?.traceId,
      span_id: req.trace?.spanId,
      request_id: req.requestId,
      method: req.method,
      path: safePath,
      route,
      status: res.statusCode,
      ms: Math.round(ms * 10) / 10,
    });
  });
  next();
}

/** GET /api/metrics handler — Prometheus text exposition; token required in production. */
export function metricsHandler(req: Request, res: Response): void {
  const token = process.env.KYG_METRICS_TOKEN?.trim();
  if (!token && process.env.NODE_ENV === "production") {
    res.status(503).json({ message: "metrics endpoint is not configured", error: "Service Unavailable", statusCode: 503 });
    return;
  }
  if (token) {
    const header = req.headers.authorization;
    const supplied = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const expectedBytes = Buffer.from(token, "utf8");
    const suppliedBytes = Buffer.from(supplied, "utf8");
    const valid = suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
    if (!valid) {
      res.status(401).json({ message: "metrics token required", error: "Unauthorized", statusCode: 401 });
      return;
    }
  }
  void register.metrics().then((body) => {
    res.status(200);
    res.setHeader("Content-Type", register.contentType);
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  }).catch(() => {
    if (!res.headersSent) res.status(503).json({ message: "metrics temporarily unavailable", statusCode: 503 });
  });
}
