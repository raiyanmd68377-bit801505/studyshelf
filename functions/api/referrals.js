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

async function liveClassInfo(db, env) {
  try {
    const result = await db.prepare(
      "SELECT title, teacher_name, description, starts_at, ends_at, status, join_url " +
      "FROM live_classes ORDER BY starts_at ASC LIMIT 100"
    ).all();
    const now = Math.floor(Date.now() / 1000);
    const entries = (result.results || []).map((row) => {
      const start = Number(row.starts_at || 0);
      const end = row.ends_at == null ? null : Number(row.ends_at);
      let status = row.status === "completed" ? "completed"
        : row.status === "backlog" ? (safeHttpUrl(row.replay_url || "") ? "completed" : "backlog")
        : row.status === "live" ? "live" : "scheduled";
      if (row.status !== "completed" && end && end <= now) {
        status = safeHttpUrl(row.replay_url || "") ? "completed" : "backlog";
      } else if (status === "scheduled" && start <= now) status = "live";
      return { ...row, starts_at: start, status };
    });
    const selected = entries.find((item) => item.status === "live")
      || entries.filter((item) => item.status === "scheduled").sort((a, b) => a.starts_at - b.starts_at)[0];
    if (selected) {
      const isLive = selected.status === "live" && Boolean(safeHttpUrl(selected.join_url || ""));
      const when = new Date(selected.starts_at * 1000).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short"
      });
      return {
        status: isLive ? "live" : "coming_soon",
        title: cleanText(selected.title, 120),
        note: cleanText(selected.description || (
          isLive ? "The session is live. Open the official class link to join."
            : "Scheduled for " + when + " IST."
        ), 400),
        watchUrl: isLive ? safeHttpUrl(selected.join_url || "") : ""
      };
    }
    if (entries.some((item) => item.status === "backlog" || item.status === "completed")) {
      return {
        status: "coming_soon",
        title: "Next Live Class Coming Soon",
        note: "Missed and past classes remain in the StudyShelf class library. Open the class page for catch-up access, or watch the replay when an official recording is added.",
        watchUrl: ""
      };
    }
  } catch {
    // Keep the previous environment-configured class working until the owner
    // starts managing schedules from the private Live Class Manager.
  }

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
  const unlocked = count >= GOAL;
  const publicLiveClass = unlocked
    ? liveClass
    : { status: liveClass.status, title: liveClass.title, note: "Complete 10 unique invite opens to unlock the official join link." };
  return { code, count, goal: GOAL, unlocked, liveClass: publicLiveClass, visitStatus };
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

    return json(await summary(env.EVIL_DB, code, await liveClassInfo(env.EVIL_DB, env), visitStatus));
  } catch {
    return json({ error: "REFERRAL_SERVICE_ERROR", message: "Invite service could not save this visit. Please try again shortly." }, 503);
  }
}
