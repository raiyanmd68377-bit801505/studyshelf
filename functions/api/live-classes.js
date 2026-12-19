import { getSessionUser, sameOrigin } from "../_lib/auth.js";
import { cleanText, json, stableId } from "../_lib/core.js";

const STATUSES = new Set(["scheduled", "live", "backlog", "completed"]);
const MAX_CLASSES = 100;

async function ensureTable(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS live_classes (" +
    "id TEXT PRIMARY KEY, title TEXT NOT NULL, teacher_name TEXT NOT NULL, " +
    "description TEXT NOT NULL DEFAULT '', starts_at INTEGER NOT NULL, ends_at INTEGER, " +
    "status TEXT NOT NULL DEFAULT 'scheduled', join_url TEXT NOT NULL DEFAULT '', " +
    "replay_url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', " +
    "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
  ).run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_live_classes_start ON live_classes(starts_at)"
  ).run();
}

function httpsUrl(value, max = 1200) {
  const candidate = cleanText(value, max);
  return /^https:\/\//i.test(candidate) ? candidate : "";
}

function effectiveStatus(row, now) {
  const manual = STATUSES.has(row.status) ? row.status : "scheduled";
  const start = Number(row.starts_at || 0);
  const end = row.ends_at == null ? null : Number(row.ends_at);
  // Only a finished/archived session can become REPLAY AVAILABLE.
  // If no official replay exists, keep it in BACKLOG with its class-page link.
  if (manual === "completed") return "completed";
  if (manual === "backlog") return httpsUrl(row.replay_url || "") ? "completed" : "backlog";
  if (end && end <= now) return httpsUrl(row.replay_url || "") ? "completed" : "backlog";
  if (manual === "live") return "live";
  if (start <= now && (!end || end > now)) return "live";
  return "scheduled";
}

function publicClass(row, now) {
  return {
    id: row.id,
    title: row.title,
    teacherName: row.teacher_name,
    description: row.description,
    startsAt: Number(row.starts_at),
    endsAt: row.ends_at == null ? null : Number(row.ends_at),
    status: effectiveStatus(row, now),
    joinUrl: httpsUrl(row.join_url),
    replayUrl: httpsUrl(row.replay_url),
    imageUrl: httpsUrl(row.image_url, 1000),
    updatedAt: Number(row.updated_at || 0)
  };
}

function sortClasses(classes) {
  const rank = { live: 0, scheduled: 1, backlog: 2, completed: 3 };
  return classes.sort((a, b) => {
    const byStatus = rank[a.status] - rank[b.status];
    if (byStatus) return byStatus;
    return (a.status === "completed" || a.status === "backlog")
      ? b.startsAt - a.startsAt
      : a.startsAt - b.startsAt;
  });
}

async function isAdmin(request, env) {
  const allowedEmail = cleanText(env.LIVE_CLASS_ADMIN_EMAIL || "", 320).toLowerCase();
  if (!allowedEmail) return { allowed: false, reason: "ADMIN_NOT_CONFIGURED" };
  const user = await getSessionUser(request, env);
  if (!user) return { allowed: false, reason: "SIGN_IN_REQUIRED" };
  if (String(user.email || "").trim().toLowerCase() !== allowedEmail) {
    return { allowed: false, reason: "NOT_ADMIN" };
  }
  return { allowed: true, user };
}

function validatePayload(body) {
  const title = cleanText(body?.title, 120);
  const teacherName = cleanText(body?.teacherName, 100);
  const description = cleanText(body?.description, 700);
  const startsAt = Number(body?.startsAt);
  const endsAt = body?.endsAt == null || body.endsAt === "" ? null : Number(body.endsAt);
  const status = cleanText(body?.status || "scheduled", 20);
  const joinUrl = httpsUrl(body?.joinUrl);
  const replayUrl = httpsUrl(body?.replayUrl);
  const imageUrl = httpsUrl(body?.imageUrl, 1000);

  if (!title || !teacherName) {
    return { error: "Please enter both the class title and teacher name." };
  }
  if (!Number.isSafeInteger(startsAt) || startsAt <= 0) {
    return { error: "Please choose a valid class date and start time." };
  }
  if (endsAt === null || !Number.isSafeInteger(endsAt) || endsAt <= startsAt) {
    return { error: "Please choose an end time later than the start time. This lets StudyShelf move the class into Backlog automatically." };
  }
  if (!STATUSES.has(status)) {
    return { error: "Choose Upcoming, Live, Backlog or Archived." };
  }
  for (const field of ["joinUrl", "replayUrl", "imageUrl"]) {
    if (body?.[field] && !({ joinUrl, replayUrl, imageUrl })[field]) {
      return { error: "Links and image URLs must use HTTPS." };
    }
  }
  return { value: { title, teacherName, description, startsAt, endsAt, status, joinUrl, replayUrl, imageUrl } };
}

async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 9000) throw new Error("REQUEST_TOO_LARGE");
  return JSON.parse(raw);
}

function getVisitorCookie(request) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const item = part.trim();
    if (item.startsWith("ss_ref_visitor=")) {
      try { return decodeURIComponent(item.slice("ss_ref_visitor=".length)); } catch { return ""; }
    }
  }
  return "";
}

async function referralUnlocked(request, db) {
  const visitorId = getVisitorCookie(request);
  if (!/^[a-f0-9-]{36}$/i.test(visitorId)) return false;
  const visitorHash = await stableId("studyshelf-referral-v1:" + visitorId);
  const own = await db.prepare(
    "SELECT code FROM referral_codes WHERE creator_hash = ?"
  ).bind(visitorHash).first();
  if (!own?.code) return false;
  const total = await db.prepare(
    "SELECT COUNT(*) AS total FROM referral_visits WHERE referral_code = ?"
  ).bind(own.code).first();
  return Number(total?.total || 0) >= 10;
}

export async function onRequestGet({ request, env }) {
  if (!env.EVIL_DB) {
    return json({ error: "STORAGE_NOT_READY", message: "Class storage is not connected." }, 503);
  }
  try {
    await ensureTable(env.EVIL_DB);
    const auth = await isAdmin(request, env);
    // One-time import of the existing environment-configured live class.
    // It only runs for the verified owner and only when the new class table is empty.
    if (auth.allowed && String(env.LIVE_CLASS_STATUS || "").toLowerCase() === "live") {
      const existing = await env.EVIL_DB.prepare(
        "SELECT COUNT(*) AS total FROM live_classes"
      ).first();
      const legacyUrl = httpsUrl(env.LIVE_CLASS_URL || "");
      if (Number(existing?.total || 0) === 0 && legacyUrl) {
        await env.EVIL_DB.prepare(
          "INSERT OR IGNORE INTO live_classes (id, title, teacher_name, description, starts_at, ends_at, status, " +
          "join_url, replay_url, image_url, created_at, updated_at) " +
          "VALUES ('legacy-live-class', ?, ?, ?, unixepoch(), NULL, 'live', ?, '', ?, unixepoch(), unixepoch())"
        ).bind(
          cleanText(env.LIVE_CLASS_TITLE || "Prashant Bhaiya — Live Class", 120),
          cleanText(env.LIVE_CLASS_TEACHER || "Prashant Bhaiya", 100),
          cleanText(env.LIVE_CLASS_NOTE || "Current live class imported into the StudyShelf class library.", 700),
          legacyUrl,
          httpsUrl(env.LIVE_CLASS_IMAGE_URL || "https://pbs.twimg.com/profile_images/1973343202930544640/R_as1Ke9.jpg", 1000)
        ).run();
      }
    }
    const unlocked = auth.allowed || await referralUnlocked(request, env.EVIL_DB);
    if (!unlocked) {
      return json({ classes: [], canManage: false, unlocked: false, adminState: auth.reason || "LOCKED" });
    }
    const result = await env.EVIL_DB.prepare(
      "SELECT id, title, teacher_name, description, starts_at, ends_at, status, " +
      "join_url, replay_url, image_url, updated_at FROM live_classes"
    ).all();
    const now = Math.floor(Date.now() / 1000);
    const classes = sortClasses((result.results || [])
      .map((row) => publicClass(row, now)))
      .slice(0, MAX_CLASSES);
    return json({ classes, canManage: auth.allowed, unlocked: true, adminState: auth.allowed ? "READY" : "LOCKED" });
  } catch {
    return json({ error: "LIVE_CLASSES_UNAVAILABLE", message: "Class list could not be loaded. Please try again." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY" }, 503);
  const auth = await isAdmin(request, env);
  if (!auth.allowed) {
    const status = auth.reason === "SIGN_IN_REQUIRED" ? 401
      : auth.reason === "NOT_ADMIN" ? 403 : 503;
    return json({ error: auth.reason, message: "Live Class Manager access is not available for this account yet." }, status);
  }
  let body;
  try { body = await readBody(request); }
  catch { return json({ error: "INVALID_REQUEST", message: "The request could not be read." }, 400); }
  const validated = validatePayload(body);
  if (validated.error) return json({ error: "INVALID_CLASS", message: validated.error }, 400);

  try {
    await ensureTable(env.EVIL_DB);
    const item = validated.value;
    const id = crypto.randomUUID();
    await env.EVIL_DB.prepare(
      "INSERT INTO live_classes (id, title, teacher_name, description, starts_at, ends_at, status, " +
      "join_url, replay_url, image_url, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch(), unixepoch())"
    ).bind(id, item.title, item.teacherName, item.description, item.startsAt, item.endsAt,
      item.status, item.joinUrl, item.replayUrl, item.imageUrl).run();
    return json({ saved: true, id }, 201);
  } catch {
    return json({ error: "SAVE_FAILED", message: "Class could not be saved. Please retry." }, 503);
  }
}

export async function onRequestPut({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY" }, 503);
  const auth = await isAdmin(request, env);
  if (!auth.allowed) {
    const status = auth.reason === "SIGN_IN_REQUIRED" ? 401
      : auth.reason === "NOT_ADMIN" ? 403 : 503;
    return json({ error: auth.reason, message: "Live Class Manager access is not available for this account yet." }, status);
  }
  let body;
  try { body = await readBody(request); }
  catch { return json({ error: "INVALID_REQUEST", message: "The request could not be read." }, 400); }
  const id = cleanText(body?.id, 80);
  const validated = validatePayload(body);
  if (!id || validated.error) {
    return json({ error: "INVALID_CLASS", message: validated.error || "Class ID is missing." }, 400);
  }

  try {
    await ensureTable(env.EVIL_DB);
    const item = validated.value;
    const result = await env.EVIL_DB.prepare(
      "UPDATE live_classes SET title = ?, teacher_name = ?, description = ?, starts_at = ?, ends_at = ?, " +
      "status = ?, join_url = ?, replay_url = ?, image_url = ?, updated_at = unixepoch() WHERE id = ?"
    ).bind(item.title, item.teacherName, item.description, item.startsAt, item.endsAt, item.status,
      item.joinUrl, item.replayUrl, item.imageUrl, id).run();
    if (Number(result?.meta?.changes || 0) === 0) {
      return json({ error: "CLASS_NOT_FOUND", message: "This class no longer exists. Refresh the list." }, 404);
    }
    return json({ saved: true, id });
  } catch {
    return json({ error: "UPDATE_FAILED", message: "Class could not be updated. Please retry." }, 503);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY" }, 503);
  const auth = await isAdmin(request, env);
  if (!auth.allowed) {
    const status = auth.reason === "SIGN_IN_REQUIRED" ? 401
      : auth.reason === "NOT_ADMIN" ? 403 : 503;
    return json({ error: auth.reason, message: "Live Class Manager access is not available for this account yet." }, status);
  }
  let body;
  try { body = await readBody(request); }
  catch { return json({ error: "INVALID_REQUEST", message: "The request could not be read." }, 400); }
  const id = cleanText(body?.id, 80);
  if (!id) return json({ error: "INVALID_CLASS", message: "Class ID is missing." }, 400);

  try {
    await ensureTable(env.EVIL_DB);
    const result = await env.EVIL_DB.prepare(
      "DELETE FROM live_classes WHERE id = ?"
    ).bind(id).run();
    if (Number(result?.meta?.changes || 0) === 0) {
      return json({ error: "CLASS_NOT_FOUND", message: "This class no longer exists." }, 404);
    }
    return json({ deleted: true, id });
  } catch {
    return json({ error: "DELETE_FAILED", message: "Class could not be deleted. Please retry." }, 503);
  }
}
