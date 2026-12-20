import { sameOrigin } from "../_lib/auth.js";
import { cleanText, json, stableId } from "../_lib/core.js";

const COOKIE_NAME = "ss_ref_visitor";
const VISITOR_RE = /^[a-f0-9-]{36}$/i;
const PROGRESS_STATES = new Set(["started", "watched", "partial", "missed"]);

async function ensureTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS live_class_progress (" +
    "visitor_hash TEXT NOT NULL, class_id TEXT NOT NULL, status TEXT NOT NULL, " +
    "updated_at INTEGER NOT NULL, PRIMARY KEY (visitor_hash, class_id))"
  ).run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_live_class_progress_updated ON live_class_progress(visitor_hash, updated_at)"
  ).run();
}

function getVisitorId(request) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const item = part.trim();
    if (!item.startsWith(COOKIE_NAME + "=")) continue;
    try {
      const value = decodeURIComponent(item.slice(COOKIE_NAME.length + 1));
      return VISITOR_RE.test(value) ? value : "";
    } catch {
      return "";
    }
  }
  return "";
}

async function getVisitorHash(request) {
  const visitorId = getVisitorId(request);
  return visitorId ? stableId("studyshelf-referral-v1:" + visitorId) : "";
}

export async function onRequestGet({ request, env }) {
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY", progress: [] }, 503);
  try {
    await ensureTable(env.EVIL_DB);
    const visitorHash = await getVisitorHash(request);
    if (!visitorHash) return json({ progress: [] });
    const result = await env.EVIL_DB.prepare(
      "SELECT class_id, status, updated_at FROM live_class_progress " +
      "WHERE visitor_hash = ? ORDER BY updated_at DESC"
    ).bind(visitorHash).all();
    return json({
      progress: (result.results || []).map((row) => ({
        classId: row.class_id,
        status: row.status,
        updatedAt: Number(row.updated_at || 0)
      }))
    });
  } catch {
    return json({ error: "PROGRESS_LOAD_FAILED", message: "Saved class progress could not be loaded." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY" }, 503);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 1200) return json({ error: "REQUEST_TOO_LARGE" }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "INVALID_REQUEST" }, 400);
  }

  const classId = cleanText(body?.classId, 80);
  const status = cleanText(body?.status, 20);
  if (!classId || !PROGRESS_STATES.has(status)) {
    return json({ error: "INVALID_PROGRESS", message: "Choose a valid class and watch status." }, 400);
  }

  try {
    await ensureTable(env.EVIL_DB);
    const visitorHash = await getVisitorHash(request);
    if (!visitorHash) {
      return json({ error: "VISITOR_REQUIRED", message: "Reload StudyShelf so this browser can be identified for its saved class history." }, 400);
    }

    const classRow = await env.EVIL_DB.prepare(
      "SELECT id FROM live_classes WHERE id = ? LIMIT 1"
    ).bind(classId).first();
    if (!classRow) return json({ error: "CLASS_NOT_FOUND", message: "This class is no longer in the class library." }, 404);

    await env.EVIL_DB.prepare(
      "INSERT INTO live_class_progress (visitor_hash, class_id, status, updated_at) " +
      "VALUES (?, ?, ?, unixepoch()) " +
      "ON CONFLICT(visitor_hash, class_id) DO UPDATE SET status = excluded.status, updated_at = unixepoch()"
    ).bind(visitorHash, classId, status).run();

    const saved = await env.EVIL_DB.prepare(
      "SELECT status, updated_at FROM live_class_progress WHERE visitor_hash = ? AND class_id = ?"
    ).bind(visitorHash, classId).first();
    return json({
      saved: true,
      classId,
      status: saved?.status || status,
      updatedAt: Number(saved?.updated_at || 0)
    });
  } catch {
    return json({ error: "PROGRESS_SAVE_FAILED", message: "Your class status could not be saved. Please try again." }, 503);
  }
}
