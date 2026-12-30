import { join } from "node:path";

/** Shared validation and storage rules for Citizen Voice and structured reviews. */
export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MiB per file (free tier)
export const MAX_TOTAL_BYTES = 16 * 1024 * 1024; // hard aggregate cap per request (free tier)
export const SUPPORTER_MAX_FILES = 6;
export const SUPPORTER_MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MiB per file
export const SUPPORTER_MAX_TOTAL_BYTES = 60 * 1024 * 1024; // hard aggregate cap per request

export interface MediaLimits {
  files: number;
  fileBytes: number;
  totalBytes: number;
}

/** Entitlement is resolved by SupporterAuthGuard before this interceptor runs. */
export function mediaLimits(supporter: boolean): MediaLimits {
  return supporter
    ? { files: SUPPORTER_MAX_FILES, fileBytes: SUPPORTER_MAX_FILE_BYTES, totalBytes: SUPPORTER_MAX_TOTAL_BYTES }
    : { files: MAX_FILES, fileBytes: MAX_FILE_BYTES, totalBytes: MAX_TOTAL_BYTES };
}
export const UPLOAD_DIR = process.env.KYG_UPLOAD_DIR ?? join(__dirname, "..", "uploads", "voice");
export const MEDIA_NAME_RE = /^[\w-]+\.(jpg|jpeg|png|webp|mp4|webm)$/;
const STORAGE_BUCKET = process.env.KYG_STORAGE_BUCKET?.trim() || "voice-media";

export interface Sniffed {
  kind: "image" | "video";
  mime: string;
  ext: string;
}

/** Magic-byte sniff of accepted formats; declared MIME is never trusted alone. */
export function sniffMedia(buf: Buffer): Sniffed | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: "image", mime: "image/png", ext: "png" };
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return { kind: "image", mime: "image/webp", ext: "webp" };
  }
  if (buf.length >= 12 && buf.toString("ascii", 4, 8) === "ftyp") {
    return { kind: "video", mime: "video/mp4", ext: "mp4" };
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { kind: "video", mime: "video/webm", ext: "webm" };
  }
  return null;
}

export interface StorageConfig {
  url: string;
  key: string;
  bucket: string;
}

/** Supabase Storage settings — service-role credentials remain server-only.
 * The configured bucket must be PRIVATE; public reads are proxied through the
 * API only after checking that the owning post or review is published. */
export function storageConfig(): StorageConfig | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key, bucket: STORAGE_BUCKET };
}

/** Best-effort removal of objects already pushed to storage (rollback path). */
export async function storageDelete(cfg: StorageConfig, fileName: string): Promise<void> {
  try {
    await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${fileName}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    /* best effort */
  }
}

export interface MediaRecord {
  id: string;
  kind: string;
  file_name: string;
  mime: string;
  bytes: number;
}

export function presentMedia(m: MediaRecord) {
  // Never expose a public Supabase object URL or service-role credential.
  // Reviews override this with their own status-checked media endpoint.
  return {
    id: m.id,
    kind: m.kind,
    url: `/api/voice/media/${encodeURIComponent(m.file_name)}`,
    mime: m.mime,
    bytes: m.bytes,
  };
}
