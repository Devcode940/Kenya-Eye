import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { memoryStorage } from "multer";
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Request, Response } from "express";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";
import { CitizenAuthGuard, type CitizenRequest } from "./auth/citizen-auth.guard";

/**
 * Citizen Voice — public, citizen-authored content:
 *
 *   • Posts: service-delivery proofs (must carry image/video media),
 *     complaints, and reviews (must carry a 1–5 rating), scoped to a county
 *     or national, with threaded comments.
 *   • Chat: persisted channels — `national` and `county:<code>` — polled by
 *     the client (REST keeps this deployable behind any HTTP proxy; no
 *     WebSocket upgrade required).
 *
 * Uploaded media is validated by magic bytes (never trusting the declared
 * MIME alone), stored under KYG_UPLOAD_DIR (default server/uploads/voice/)
 * under a generated UUID name, and served back through GET voice/media/:file
 * with Range support for video players. Public reads only ever return
 * status='published' rows; admins hide content via the PATCH endpoints.
 *
 * There is no seed data: tables start empty and every row originates from a
 * real submission.
 */

const MAX_FILES = 3;
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MiB per file
const MAX_TOTAL_BYTES = 16 * 1024 * 1024; // hard aggregate cap per request
const UPLOAD_DIR = process.env.KYG_UPLOAD_DIR ?? join(__dirname, "..", "uploads", "voice");
const MEDIA_NAME_RE = /^[\w-]+\.(jpg|jpeg|png|webp|mp4|webm)$/;
const STORAGE_BUCKET = process.env.KYG_STORAGE_BUCKET?.trim() || "voice-media";

/** Supabase Storage settings — service-role credentials remain server-only.
 * The configured bucket must be PRIVATE; public reads are proxied through the
 * API only after checking that the owning post is published. */
function storageConfig(): { url: string; key: string; bucket: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key, bucket: STORAGE_BUCKET };
}

/** Best-effort removal of objects already pushed to storage (rollback path). */
async function storageDelete(cfg: { url: string; key: string; bucket: string }, fileName: string): Promise<void> {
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

/* ----------------------------- validation ----------------------------- */

export class CreatePostDto {
  @IsIn(["service_proof", "complaint", "review"])
  kind!: "service_proof" | "complaint" | "review";

  /** 1–5 stars — required for reviews, rejected for other kinds (checked in the handler). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsIn(["national", "county"])
  scope!: "national" | "county";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(47)
  countyCode?: number;

  /** County name alternative — resolved against the county master list. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  county?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(140)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  author?: string;
}

export class CreateCommentDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  author?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body!: string;

  /** Parent comment id for one-level replies. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  parentId?: string;
}

export class CreateChatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  channel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  author?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}

export class UpdateStatusDto {
  @IsIn(["published", "hidden"])
  status!: "published" | "hidden";
}

/* ------------------------------ rows/types ------------------------------ */

interface PostRow {
  id: string;
  kind: string;
  scope: string;
  county_code: number | null;
  county_name: string | null;
  title: string;
  body: string;
  author: string;
  status: string;
  created_at: string;
  comment_count: number;
  rating: number | null;
}

interface MediaRow {
  id: string;
  post_id: string;
  kind: string;
  file_name: string;
  mime: string;
  bytes: number;
}

interface CommentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  author: string;
  body: string;
  status: string;
  created_at: string;
}

interface ChatRow {
  id: string;
  channel: string;
  author: string;
  body: string;
  status: string;
  created_at: string;
}

const POST_SELECT = `
  SELECT p.id, p.kind, p.scope, p.county_code, c.name AS county_name, p.title, p.body,
         p.author, p.status, p.created_at, p.rating,
         (SELECT COUNT(*) FROM citizen_comments cc WHERE cc.post_id = p.id AND cc.status = 'published') AS comment_count
    FROM citizen_posts p
    LEFT JOIN counties c ON c.code = p.county_code`;

function presentMedia(m: MediaRow) {
  // Never expose a public Supabase object URL or service-role credential.
  return {
    id: m.id,
    kind: m.kind,
    url: `/api/voice/media/${encodeURIComponent(m.file_name)}`,
    mime: m.mime,
    bytes: m.bytes,
  };
}

function presentPost(p: PostRow, media: MediaRow[]) {
  return {
    id: p.id,
    kind: p.kind,
    scope: p.scope,
    countyCode: p.county_code,
    countyName: p.county_name,
    title: p.title,
    body: p.body,
    author: p.author,
    rating: p.rating ?? null,
    createdAt: p.created_at,
    commentCount: Number(p.comment_count ?? 0),
    media: media.map(presentMedia),
  };
}

function presentComment(c: CommentRow) {
  return {
    id: c.id,
    parentId: c.parent_id,
    author: c.author,
    body: c.body,
    createdAt: c.created_at,
  };
}

function presentChat(m: ChatRow) {
  return { id: m.id, channel: m.channel, author: m.author, body: m.body, createdAt: m.created_at };
}

/* ----------------------------- media sniffing ---------------------------- */

interface Sniffed {
  kind: "image" | "video";
  mime: string;
  ext: string;
}

/** Magic-byte sniff of the formats we accept. The client-declared MIME is
 * never trusted on its own — the stored extension and content type come from
 * what the bytes actually are. */
function sniffMedia(buf: Buffer): Sniffed | null {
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

const CHANNEL_NATIONAL = "national";
const CHANNEL_COUNTY_RE = /^county:(\d{1,2})$/;

function parseIntParam(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/* ------------------------------ controller ------------------------------ */

@Controller("voice")
export class CitizenVoiceController {
  constructor(private readonly db: DatabaseService) {}

  /* ------------------------------ posts ------------------------------ */

  /** Public feed. Unknown enum values and unresolvable counties return []
   * (finance-style no-match); q matches title, body or author. */
  @Get("posts")
  async listPosts(
    @Query("kind") kind?: string,
    @Query("scope") scope?: string,
    @Query("county") county?: string,
    @Query("q") q?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const where: string[] = ["p.status = 'published'"];
    const params: (string | number)[] = [];

    if (kind !== undefined && kind !== "" && kind !== "service_proof" && kind !== "complaint" && kind !== "review") return emptyPage();
    if (kind === "service_proof" || kind === "complaint" || kind === "review") {
      params.push(kind);
      where.push(`p.kind = $${params.length}`);
    }
    if (scope !== undefined && scope !== "" && scope !== "national" && scope !== "county") return emptyPage();
    if (scope === "national") where.push("p.county_code IS NULL");
    if (scope === "county") where.push("p.county_code IS NOT NULL");

    if (county !== undefined && county !== "") {
      const code = await this.db.resolveCountyCode(null, county);
      if (code == null) return emptyPage();
      params.push(code);
      where.push(`p.county_code = $${params.length}`);
    }

    const needle = q?.trim().toLowerCase();
    if (needle) {
      // One distinct parameter per predicate (sqlite driver rewrites each $n).
      params.push(`%${needle}%`);
      const byTitle = `$${params.length}`;
      params.push(`%${needle}%`);
      const byBody = `$${params.length}`;
      params.push(`%${needle}%`);
      const byAuthor = `$${params.length}`;
      where.push(`(LOWER(p.title) LIKE ${byTitle} OR LOWER(p.body) LIKE ${byBody} OR LOWER(p.author) LIKE ${byAuthor})`);
    }

    const limit = parseIntParam(limitRaw, 30, 1, 100);
    const offset = parseIntParam(offsetRaw, 0, 0, 100000);
    const whereSql = `WHERE ${where.join(" AND ")}`;

    const totalRow = await this.db.queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM citizen_posts p ${whereSql}`,
      params,
    );
    const rows = await this.db.query<PostRow>(
      `${POST_SELECT} ${whereSql} ORDER BY p.created_at DESC, p.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    const media = await this.mediaForPosts(rows.map((r) => r.id));
    return {
      items: rows.map((r) => presentPost(r, media.get(r.id) ?? [])),
      total: Number(totalRow?.n ?? 0),
      limit,
      offset,
    };
  }

  /** Public post detail: media + published comment thread (one reply level). */
  @Get("posts/:id")
  async getPost(@Param("id") id: string) {
    const row = await this.db.queryOne<PostRow>(`${POST_SELECT} WHERE p.id = $1 AND p.status = 'published'`, [id]);
    if (!row) throw new NotFoundException("post not found");

    const media = await this.mediaForPosts([id]);
    const comments = await this.db.query<CommentRow>(
      "SELECT * FROM citizen_comments WHERE post_id = $1 AND status = 'published' ORDER BY created_at, id",
      [id],
    );
    const roots = comments.filter((c) => c.parent_id == null).map(presentComment);
    const replies = comments.filter((c) => c.parent_id != null);
    const withReplies = roots.map((root) => ({
      ...root,
      replies: replies.filter((r) => r.parent_id === root.id).map(presentComment),
    }));
    return { ...presentPost(row, media.get(id) ?? []), comments: withReplies };
  }

  /** Create a post. Multipart/form-data: fields per CreatePostDto plus up to
   * 6 files under `media`. Service proofs must include at least one file. */
  @Post("posts")
  @HttpCode(201)
  @UseGuards(CitizenAuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(
    FilesInterceptor("media", MAX_FILES, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES, fields: 12, parts: 16 },
    }),
  )
  async createPost(@Body() dto: CreatePostDto, @Req() req: CitizenRequest, @UploadedFiles() files?: Express.Multer.File[]) {
    // Attribution always comes from the verified account, never the client field.
    const author = req.citizen?.name || "Anonymous";
    // Express models req.files loosely (object keyed by field, array, or
    // absent) — narrow to a real array before any use so no code path can treat
    // a string or map as the file list.
    const uploaded: Express.Multer.File[] = Array.isArray(files) ? files : [];

    let countyCode: number | null = null;
    if (dto.scope === "county") {
      countyCode = await this.db.resolveCountyCode(dto.countyCode ?? null, dto.county ?? null);
      if (countyCode == null) {
        throw new BadRequestException("county scope requires a valid countyCode or county name");
      }
    }
    if (dto.kind === "service_proof" && uploaded.length === 0) {
      throw new BadRequestException("a service proof must include at least one image or video");
    }
    if (dto.kind === "review" && dto.rating == null) {
      throw new BadRequestException("a review must include a rating of 1 to 5");
    }
    if (dto.kind !== "review" && dto.rating != null) {
      throw new BadRequestException("ratings apply to reviews only");
    }
    if (uploaded.length > MAX_FILES) throw new BadRequestException(`at most ${MAX_FILES} media files per post`);
    const aggregateBytes = uploaded.reduce((sum, file) => sum + (Buffer.isBuffer(file.buffer) ? file.buffer.length : 0), 0);
    if (aggregateBytes > MAX_TOTAL_BYTES) {
      throw new BadRequestException(`combined media size must not exceed ${MAX_TOTAL_BYTES / (1024 * 1024)} MiB`);
    }

    // Validate every file by its bytes before writing anything to disk.
    const planned: { file: Express.Multer.File; sniff: Sniffed; fileName: string }[] = [];
    for (const file of uploaded) {
      if (!file.buffer || file.buffer.length === 0) throw new BadRequestException("empty media file");
      const sniff = sniffMedia(file.buffer);
      if (!sniff) throw new BadRequestException("unsupported media — accepted: JPEG, PNG, WebP images; MP4, WebM videos");
      const declared = (file.mimetype ?? "").toLowerCase();
      if (declared !== sniff.mime) {
        throw new BadRequestException(`media type mismatch: file declared ${declared || "missing"} but content is ${sniff.mime}`);
      }
      planned.push({ file, sniff, fileName: `${randomUUID()}.${sniff.ext}` });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const written: string[] = [];
    const storage = storageConfig();
    const stored: string[] = [];
    try {
      mkdirSync(UPLOAD_DIR, { recursive: true });
      for (const p of planned) {
        writeFileSync(join(UPLOAD_DIR, p.fileName), p.file.buffer);
        written.push(p.fileName);
      }
      // Push uploads to Supabase Storage when configured (canonical location
      // for ephemeral serverless disks). Failure rolls the whole post back —
      // a published post must never carry media that cannot be served.
      if (storage) {
        for (const p of planned) {
          const put = await fetch(`${storage.url}/storage/v1/object/${storage.bucket}/${p.fileName}`, {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${storage.key}`,
              apikey: storage.key,
              "Content-Type": p.sniff.mime,
              "x-upsert": "false",
            },
            body: p.file.buffer,
            signal: AbortSignal.timeout(20_000),
          });
          if (!put.ok) throw new Error(`storage upload failed (${put.status})`);
          stored.push(p.fileName);
        }
      }
      await this.db.execute(
        "INSERT INTO citizen_posts (id, kind, scope, county_code, title, body, author, status, created_at, rating) VALUES ($1,$2,$3,$4,$5,$6,$7,'published',$8,$9)",
        [id, dto.kind, dto.scope, countyCode, dto.title.trim(), dto.body.trim(), author, now, dto.rating ?? null],
      );
      for (const p of planned) {
        await this.db.execute(
          "INSERT INTO citizen_post_media (id, post_id, kind, file_name, mime, bytes, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [randomUUID(), id, p.sniff.kind, p.fileName, p.sniff.mime, p.file.buffer.length, now],
        );
      }
    } catch (err) {
      // Best-effort rollback so a failed insert never leaves orphan files/rows.
      for (const name of written) {
        try {
          unlinkSync(join(UPLOAD_DIR, name));
        } catch {
          /* already gone */
        }
      }
      if (storage) {
        for (const name of stored) await storageDelete(storage, name);
      }
      try {
        await this.db.execute("DELETE FROM citizen_post_media WHERE post_id = $1", [id]);
        await this.db.execute("DELETE FROM citizen_posts WHERE id = $1", [id]);
      } catch {
        /* nothing committed */
      }
      throw err;
    }

    const row = await this.db.queryOne<PostRow>(`${POST_SELECT} WHERE p.id = $1`, [id]);
    const media = await this.mediaForPosts([id]);
    return presentPost(row!, media.get(id) ?? []);
  }

  /* ---------------------------- comments ---------------------------- */

  @Post("posts/:id/comments")
  @HttpCode(201)
  @UseGuards(CitizenAuthGuard)
  async createComment(@Param("id") postId: string, @Body() dto: CreateCommentDto, @Req() req: CitizenRequest) {
    const author = req.citizen?.name || "Anonymous";
    const post = await this.db.queryOne<{ id: string }>(
      "SELECT id FROM citizen_posts WHERE id = $1 AND status = 'published'",
      [postId],
    );
    if (!post) throw new NotFoundException("post not found");

    if (dto.parentId) {
      const parent = await this.db.queryOne<{ post_id: string; status: string }>(
        "SELECT post_id, status FROM citizen_comments WHERE id = $1",
        [dto.parentId],
      );
      if (!parent || parent.post_id !== postId || parent.status !== "published") {
        throw new BadRequestException("parentId must reference a published comment on this post");
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      "INSERT INTO citizen_comments (id, post_id, parent_id, author, body, status, created_at) VALUES ($1,$2,$3,$4,$5,'published',$6)",
      [id, postId, dto.parentId ?? null, author, dto.body.trim(), now],
    );
    const row = await this.db.queryOne<CommentRow>("SELECT * FROM citizen_comments WHERE id = $1", [id]);
    return presentComment(row!);
  }

  /* ------------------------------ chat ------------------------------ */

  /** Latest messages of a channel, oldest-first (client polls this). */
  @Get("chat")
  async listChat(@Query("channel") channel?: string, @Query("limit") limitRaw?: string) {
    if (!channel) throw new BadRequestException("channel is required (national | county:<code>)");
    await this.assertChannel(channel);
    const limit = parseIntParam(limitRaw, 50, 1, 100);
    const rows = await this.db.query<ChatRow>(
      `SELECT * FROM (
         SELECT * FROM citizen_chat_messages
          WHERE channel = $1 AND status = 'published'
          ORDER BY created_at DESC, id DESC
          LIMIT $2
       ) latest ORDER BY created_at, id`,
      [channel, limit],
    );
    return rows.map(presentChat);
  }

  @Post("chat")
  @HttpCode(201)
  @UseGuards(CitizenAuthGuard)
  async sendChat(@Body() dto: CreateChatDto, @Req() req: CitizenRequest) {
    const author = req.citizen?.name || "Anonymous";
    await this.assertChannel(dto.channel);
    const id = randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      "INSERT INTO citizen_chat_messages (id, channel, author, body, status, created_at) VALUES ($1,$2,$3,$4,'published',$5)",
      [id, dto.channel, author, dto.body.trim(), now],
    );
    const row = await this.db.queryOne<ChatRow>("SELECT * FROM citizen_chat_messages WHERE id = $1", [id]);
    return presentChat(row!);
  }

  /* ------------------------------ media ------------------------------ */

  /** Serves a stored upload. The name is generated server-side (UUID + sniffed
   * extension); this endpoint only accepts that shape and serves from the
   * upload directory — no client-controlled paths. Express handles Range for
   * video scrubbing. */
  @Get("media/:file")
  async serveMedia(@Param("file") file: string, @Req() req: Request, @Res() res: Response) {
    const name = basename(file ?? "");
    if (!MEDIA_NAME_RE.test(name)) throw new NotFoundException("media not found");

    // A UUID is not an authorization check. Only serve files attached to a
    // currently published post; hidden/orphaned uploads remain inaccessible.
    const media = await this.db.queryOne<{ mime: string }>(
      `SELECT m.mime
         FROM citizen_post_media m
         JOIN citizen_posts p ON p.id = m.post_id
        WHERE m.file_name = $1 AND p.status = 'published'
        LIMIT 1`,
      [name],
    );
    if (!media) throw new NotFoundException("media not found");

    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const storage = storageConfig();
    if (storage) {
      // Private-bucket proxy: the service-role key never leaves the server.
      const headers: Record<string, string> = {
        Authorization: `Bearer ${storage.key}`,
        apikey: storage.key,
      };
      const range = req.headers.range;
      if (typeof range === "string" && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range)) {
        headers.Range = range;
      }
      const upstream = await fetch(
        `${storage.url}/storage/v1/object/${storage.bucket}/${encodeURIComponent(name)}`,
        { headers, signal: AbortSignal.timeout(15_000) },
      );
      if (!upstream.ok || !upstream.body) throw new NotFoundException("media not found");
      res.status(upstream.status);
      res.setHeader("Content-Type", media.mime);
      for (const header of ["content-length", "content-range", "accept-ranges"]) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream<Uint8Array>).pipe(res);
      return;
    }

    // Local disk fallback for non-serverless deployments without Supabase.
    const path = join(UPLOAD_DIR, name);
    if (!existsSync(path)) throw new NotFoundException("media not found");
    res.sendFile(path, (err) => {
      if (err && !res.headersSent) res.status(404).json({ message: "media not found" });
    });
  }

  /* ------------------------- admin moderation ------------------------- */

  /** Admin: recent posts across all statuses (for moderation). */
  @Get("admin/posts")
  @UseGuards(AdminAuthGuard)
  async adminPosts(
    @Query("status") status?: string,
    @Query("kind") kind?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const where: string[] = ["1=1"];
    const params: (string | number)[] = [];
    if (status === "published" || status === "hidden") {
      params.push(status);
      where.push(`p.status = $${params.length}`);
    }
    if (kind === "service_proof" || kind === "complaint" || kind === "review") {
      params.push(kind);
      where.push(`p.kind = $${params.length}`);
    }
    const limit = parseIntParam(limitRaw, 50, 1, 200);
    params.push(limit);
    const rows = await this.db.query<PostRow>(
      `${POST_SELECT} WHERE ${where.join(" AND ")} ORDER BY p.created_at DESC, p.id DESC LIMIT $${params.length}`,
      params,
    );
    const media = await this.mediaForPosts(rows.map((r) => r.id));
    return rows.map((r) => ({ ...presentPost(r, media.get(r.id) ?? []), status: r.status }));
  }

  /** Admin: recent comments across all posts (for moderation). */
  @Get("admin/comments")
  @UseGuards(AdminAuthGuard)
  async adminComments(@Query("limit") limitRaw?: string) {
    const limit = parseIntParam(limitRaw, 50, 1, 200);
    const rows = await this.db.query<CommentRow>(
      "SELECT * FROM citizen_comments ORDER BY created_at DESC, id DESC LIMIT $1",
      [limit],
    );
    return rows;
  }

  /** Admin: recent chat messages across all channels (for moderation). */
  @Get("admin/chat")
  @UseGuards(AdminAuthGuard)
  async adminChat(@Query("limit") limitRaw?: string) {
    const limit = parseIntParam(limitRaw, 50, 1, 200);
    const rows = await this.db.query<ChatRow>(
      "SELECT * FROM citizen_chat_messages ORDER BY created_at DESC, id DESC LIMIT $1",
      [limit],
    );
    return rows;
  }

  @Patch("posts/:id")
  @UseGuards(AdminAuthGuard)
  async setPostStatus(@Param("id") id: string, @Body() dto: UpdateStatusDto) {
    const row = await this.db.queryOne<{ id: string }>("SELECT id FROM citizen_posts WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("post not found");
    await this.db.execute("UPDATE citizen_posts SET status = $1 WHERE id = $2", [dto.status, id]);
    return { id, status: dto.status };
  }

  @Patch("comments/:id")
  @UseGuards(AdminAuthGuard)
  async setCommentStatus(@Param("id") id: string, @Body() dto: UpdateStatusDto) {
    const row = await this.db.queryOne<{ id: string }>("SELECT id FROM citizen_comments WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("comment not found");
    await this.db.execute("UPDATE citizen_comments SET status = $1 WHERE id = $2", [dto.status, id]);
    return { id, status: dto.status };
  }

  @Patch("chat/:id")
  @UseGuards(AdminAuthGuard)
  async setChatStatus(@Param("id") id: string, @Body() dto: UpdateStatusDto) {
    const row = await this.db.queryOne<{ id: string }>("SELECT id FROM citizen_chat_messages WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("chat message not found");
    await this.db.execute("UPDATE citizen_chat_messages SET status = $1 WHERE id = $2", [dto.status, id]);
    return { id, status: dto.status };
  }

  /* ------------------------------ helpers ------------------------------ */

  private async mediaForPosts(postIds: string[]): Promise<Map<string, MediaRow[]>> {
    const map = new Map<string, MediaRow[]>();
    if (postIds.length === 0) return map;
    const placeholders = postIds.map((_, i) => `$${i + 1}`).join(",");
    const rows = await this.db.query<MediaRow>(
      `SELECT * FROM citizen_post_media WHERE post_id IN (${placeholders}) ORDER BY created_at, id`,
      postIds,
    );
    for (const m of rows) {
      const arr = map.get(m.post_id) ?? [];
      arr.push(m);
      map.set(m.post_id, arr);
    }
    return map;
  }

  private async assertChannel(channel: string): Promise<void> {
    if (channel === CHANNEL_NATIONAL) return;
    const m = channel.match(CHANNEL_COUNTY_RE);
    if (!m) throw new BadRequestException("channel must be national or county:<code 1-47>");
    const code = Number(m[1]);
    if (code < 1 || code > 47) throw new BadRequestException("channel county code must be between 1 and 47");
    const hit = await this.db.queryOne<{ x: number }>("SELECT 1 AS x FROM counties WHERE code = $1", [code]);
    if (!hit) throw new BadRequestException("unknown county channel");
  }
}

function emptyPage() {
  return { items: [], total: 0, limit: 30, offset: 0 };
}
