import { sameOrigin } from "../_lib/auth.js";
import { cleanText, json, safeHttpUrl, stableId } from "../_lib/core.js";

const GOAL = 10;
const CODE_RE = /^[A-Z0-9]{12}$/;
const VISITOR_RE = /^[a-f0-9-]{36}$/i;

async function ensureTables(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS referral_codes (" +
    "code TEXT PRIMARY KEY, creator_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)"
  ).run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS referral_visits (" +
    "visitor_hash TEXT PRIMARY KEY, referral_code TEXT NOT NULL, created_at INTEGER NOT NULL, " +
    "FOREIGN KEY (referral_code) REFERENCES referral_codes(code) ON DELETE CASCADE)"
  ).run();
  await db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_referral_visits_code ON referral_visits(referral_code)"
  ).run();
}

function liveClassInfo(env) {
  const configuredUrl = safeHttpUrl(env.LIVE_CLASS_URL || "");
  const isLive = String(env.LIVE_CLASS_STATUS || "").toLowerCase() === "live" && Boolean(configuredUrl);
  return {
    status: isLive ? "live" : "coming_soon",
    title: cleanText(env.LIVE_CLASS_TITLE || "Live SST Class", 120),
    note: cleanText(env.LIVE_CLASS_NOTE || (
      "Chapter-wise SST live sessions will appear here when an official class is scheduled. Check back soon."
    ), 400),
    watchUrl: isLive ? configuredUrl : ""
  };
}

async function ownCode(db, visitorHash, proposedCode) {
  const existing = await db.prepare(
    "SELECT code FROM referral_codes WHERE creator_hash = ?"
  ).bind(visitorHash).first();
  if (existing?.code) return existing.code;

  await db.prepare(
    "INSERT OR IGNORE INTO referral_codes (code, creator_hash, created_at) VALUES (?, ?, unixepoch())"
  ).bind(proposedCode, visitorHash).run();

  const created = await db.prepare(
    "SELECT code FROM referral_codes WHERE creator_hash = ?"
  ).bind(visitorHash).first();
  return created?.code || "";
}

async function summary(db, code, liveClass, visitStatus = null) {
  const row = await db.prepare(
    "SELECT COUNT(*) AS total FROM referral_visits WHERE referral_code = ?"
  ).bind(code).first();
  const count = Number(row?.total || 0);
  return { code, count, goal: GOAL, unlocked: count >= GOAL, liveClass, visitStatus };
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN", message: "This request must come from StudyShelf." }, 403);
  if (!env.EVIL_DB) return json({ error: "STORAGE_NOT_READY", message: "Invite progress storage is not configured yet." }, 503);

  let input;
  try {
    const raw = await request.text();
    if (raw.length > 2200) return json({ error: "REQUEST_TOO_LARGE" }, 413);
    input = JSON.parse(raw);
  } catch {
    return json({ error: "INVALID_REQUEST" }, 400);
  }

  const action = cleanText(input?.action, 20);
  const visitorId = cleanText(input?.visitorId, 80);
  const proposedCode = cleanText(input?.proposedCode, 20).toUpperCase();
  if (!VISITOR_RE.test(visitorId)) {
    return json({ error: "INVALID_VISITOR", message: "Refresh the page to create a new invite profile." }, 400);
  }

  try {
    await ensureTables(env.EVIL_DB);
    const visitorHash = await stableId("studyshelf-referral-v1:" + visitorId);
    const code = await ownCode(
      env.EVIL_DB,
      visitorHash,
      CODE_RE.test(proposedCode)
        ? proposedCode
        : crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()
    );
    if (!code) return json({ error: "CODE_CREATE_FAILED", message: "Could not create your invite link. Please refresh." }, 500);

    let visitStatus = null;
    if (action === "visit") {
      const referralCode = cleanText(input?.referralCode, 20).toUpperCase();
      if (!CODE_RE.test(referralCode)) return json({ error: "INVALID_CODE", message: "This invite link is not valid." }, 400);
      const owner = await env.EVIL_DB.prepare(
        "SELECT creator_hash FROM referral_codes WHERE code = ?"
      ).bind(referralCode).first();
      if (!owner) return json({ error: "INVITE_NOT_FOUND", message: "This invite link is not valid." }, 404);

      if (owner.creator_hash === visitorHash) {
        visitStatus = "self_visit";
      } else {
        const existing = await env.EVIL_DB.prepare(
          "SELECT referral_code FROM referral_visits WHERE visitor_hash = ?"
        ).bind(visitorHash).first();
        if (existing) {
          visitStatus = existing.referral_code === referralCode
            ? "already_counted"
            : "counted_elsewhere";
        } else {
          const inserted = await env.EVIL_DB.prepare(
            "INSERT OR IGNORE INTO referral_visits (visitor_hash, referral_code, created_at) VALUES (?, ?, unixepoch())"
          ).bind(visitorHash, referralCode).run();
          visitStatus = Number(inserted?.meta?.changes || 0) > 0
            ? "counted"
            : "already_counted";
        }
      }
    } else if (action !== "profile" && action !== "summary") {
      return json({ error: "UNKNOWN_ACTION", message: "Unknown invite request." }, 400);
    }

    return json(await summary(env.EVIL_DB, code, liveClassInfo(env), visitStatus));
  } catch {
    return json({ error: "REFERRAL_SERVICE_ERROR", message: "Invite service could not save this visit. Please try again shortly." }, 503);
  }
}
