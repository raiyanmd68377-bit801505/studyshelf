import { stableId } from "../../_lib/core.js";

const CODE_RE = /^[A-Z0-9]{12}$/;
const VISITOR_RE = /^[a-f0-9-]{36}$/i;
const COOKIE_NAME = "ss_ref_visitor";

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

function cookieValue(request, name) {
  const prefix = name + "=";
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const item = part.trim();
    if (item.startsWith(prefix)) {
      try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
    }
  }
  return "";
}

function makeVisitorId() {
  return crypto.randomUUID();
}

function redirect(request, status, visitorId = "") {
  const url = new URL("/", request.url);
  url.searchParams.set("invite", status);
  url.hash = "live-access";
  const headers = new Headers({
    "Location": url.toString(),
    "Cache-Control": "no-store",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  });
  if (visitorId) {
    headers.append(
      "Set-Cookie",
      COOKIE_NAME + "=" + encodeURIComponent(visitorId) + "; Path=/; Max-Age=31536000; Secure; SameSite=Lax"
    );
  }
  return new Response(null, { status: 302, headers });
}

export async function onRequestGet({ request, env, params }) {
  const code = String(params?.code || "").trim().toUpperCase();
  if (!CODE_RE.test(code)) return redirect(request, "invalid");

  if (!env.EVIL_DB) return redirect(request, "error");

  const userAgent = request.headers.get("User-Agent") || "";
  if (/\b(bot|crawler|spider|facebookexternalhit|slackbot|discordbot|telegrambot|linkedinbot|twitterbot)\b/i.test(userAgent)) {
    return redirect(request, "preview");
  }

  try {
    await ensureTables(env.EVIL_DB);

    let visitorId = cookieValue(request, COOKIE_NAME);
    if (!VISITOR_RE.test(visitorId)) visitorId = makeVisitorId();

    const visitorHash = await stableId("studyshelf-referral-v1:" + visitorId);
    const owner = await env.EVIL_DB.prepare(
      "SELECT creator_hash FROM referral_codes WHERE code = ?"
    ).bind(code).first();
    if (!owner) return redirect(request, "invalid", visitorId);

    let status = "used";
    if (owner.creator_hash === visitorHash) {
      status = "self";
    } else {
      const existing = await env.EVIL_DB.prepare(
        "SELECT referral_code FROM referral_visits WHERE visitor_hash = ?"
      ).bind(visitorHash).first();

      if (!existing) {
        const result = await env.EVIL_DB.prepare(
          "INSERT OR IGNORE INTO referral_visits (visitor_hash, referral_code, created_at) VALUES (?, ?, unixepoch())"
        ).bind(visitorHash, code).run();
        status = Number(result?.meta?.changes || 0) > 0 ? "counted" : "used";
      } else if (existing.referral_code === code) {
        status = "duplicate";
      } else {
        status = "used";
      }
    }

    return redirect(request, status, visitorId);
  } catch {
    return redirect(request, "error");
  }
}
