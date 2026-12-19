const COOKIE_NAME = "ss_evil_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export function accountStoreReady(env) {
  return Boolean(env.EVIL_DB)
    && Boolean(env.SESSION_SECRET)
    && String(env.SESSION_SECRET).length >= 32;
}

export function accountsReady(env) {
  return env.ACCOUNTS_ENABLED === "true"
    && accountStoreReady(env)
    && Boolean(env.GOOGLE_CLIENT_ID || env.APPLE_CLIENT_ID || env.X_CLIENT_ID);
}

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

export function getCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const prefix = name + "=";
  for (const item of cookie.split(";")) {
    const part = item.trim();
    if (part.startsWith(prefix)) return part.slice(prefix.length);
  }
  return "";
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(value)));
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createSessionToken(userId, env) {
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  })));
  const key = await importHmacKey(env.SESSION_SECRET);
  const signature = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  ));
  return payload + "." + base64UrlEncode(signature);
}

export async function sessionCookie(userId, env) {
  const token = await createSessionToken(userId, env);
  return COOKIE_NAME + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + SESSION_TTL_SECONDS;
}

export function expiredSessionCookie() {
  return COOKIE_NAME + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export async function getSessionUser(request, env) {
  if (!accountsReady(env)) return null;
  const token = getCookie(request, COOKIE_NAME);
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  try {
    const key = await importHmacKey(env.SESSION_SECRET);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[1]),
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;

    const claims = decodeJsonPart(parts[0]);
    if (!claims || typeof claims.sub !== "string" || claims.exp <= Math.floor(Date.now() / 1000)) return null;

    return await env.EVIL_DB.prepare(
      "SELECT id, email, display_name, picture_url FROM users WHERE id = ? LIMIT 1"
    ).bind(claims.sub).first();
  } catch {
    return null;
  }
}

export async function verifyGoogleCredential(credential, env, expectedNonce) {
  if (typeof credential !== "string" || credential.length > 10000) return null;
  const parts = credential.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = decodeJsonPart(parts[0]);
    const claims = decodeJsonPart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return null;

    const keyResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
      headers: { "Accept": "application/json" }
    });
    if (!keyResponse.ok) return null;
    const keySet = await keyResponse.json();
    const jwk = Array.isArray(keySet.keys) ? keySet.keys.find((key) => key.kid === header.kid) : null;
    if (!jwk) return null;

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    if (!verified) return null;

    const now = Math.floor(Date.now() / 1000);
    const issuerOk = claims.iss === "accounts.google.com" || claims.iss === "https://accounts.google.com";
    if (!issuerOk || claims.aud !== env.GOOGLE_CLIENT_ID) return null;
    if (claims.exp <= now || claims.iat > now + 60) return null;
    if (!expectedNonce || claims.nonce !== expectedNonce) return null;
    if (claims.email_verified !== true || typeof claims.email !== "string" || !claims.sub) return null;

    return {
      googleSub: String(claims.sub).slice(0, 255),
      email: String(claims.email).slice(0, 320).toLowerCase(),
      displayName: String(claims.name || "StudyShelf learner").slice(0, 120),
      pictureUrl: /^https:\/\/lh3\.googleusercontent\.com\//.test(String(claims.picture || ""))
        ? String(claims.picture).slice(0, 1000)
        : ""
    };
  } catch {
    return null;
  }
}


// Provider identities are unique per provider. Never auto-merge accounts by email.
export async function createOrGetProviderUser(env, provider, subject, profile = {}) {
  const safeProvider = String(provider || "").slice(0, 20);
  const safeSubject = String(subject || "").slice(0, 255);
  if (!["google", "apple", "x"].includes(safeProvider) || !safeSubject) {
    throw new Error("Invalid provider identity.");
  }

  const existing = await env.EVIL_DB.prepare(
    "SELECT u.id, u.email, u.display_name, u.picture_url FROM auth_identities i "
    + "JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.provider_subject = ? LIMIT 1"
  ).bind(safeProvider, safeSubject).first();

  if (existing) {
    const email = String(profile.email || "").slice(0, 320);
    const displayName = String(profile.displayName || "").slice(0, 120);
    const pictureValue = String(profile.pictureUrl || "");
    const pictureUrl = pictureValue.startsWith("https://") ? pictureValue.slice(0, 1000) : "";
    await env.EVIL_DB.prepare(
      "UPDATE users SET "
      + "email = CASE WHEN ? <> '' THEN ? ELSE email END, "
      + "display_name = CASE WHEN ? <> '' THEN ? ELSE display_name END, "
      + "picture_url = CASE WHEN ? <> '' THEN ? ELSE picture_url END, "
      + "updated_at = unixepoch() WHERE id = ?"
    ).bind(email, email, displayName, displayName, pictureUrl, pictureUrl, existing.id).run();
    return await env.EVIL_DB.prepare(
      "SELECT id, email, display_name, picture_url FROM users WHERE id = ? LIMIT 1"
    ).bind(existing.id).first();
  }

  // Keep the original users table compatible while auth_identities handles providers.
  const providerKey = safeProvider === "google" ? safeSubject : safeProvider + ":" + safeSubject;
  const userId = crypto.randomUUID();
  const email = String(profile.email || "").slice(0, 320);
  const displayName = String(profile.displayName || (safeProvider === "x" ? "X user" : "StudyShelf learner")).slice(0, 120);
  const pictureValue = String(profile.pictureUrl || "");
  const pictureUrl = pictureValue.startsWith("https://") ? pictureValue.slice(0, 1000) : "";

  await env.EVIL_DB.prepare(
    "INSERT OR IGNORE INTO users (id, google_sub, email, display_name, picture_url, created_at, updated_at) "
    + "VALUES (?, ?, ?, ?, ?, unixepoch(), unixepoch())"
  ).bind(userId, providerKey, email, displayName, pictureUrl).run();

  const user = await env.EVIL_DB.prepare(
    "SELECT id, email, display_name, picture_url FROM users WHERE google_sub = ? LIMIT 1"
  ).bind(providerKey).first();
  if (!user) throw new Error("Account could not be created.");

  await env.EVIL_DB.prepare(
    "INSERT OR IGNORE INTO auth_identities (provider, provider_subject, user_id, created_at) "
    + "VALUES (?, ?, ?, unixepoch())"
  ).bind(safeProvider, safeSubject, user.id).run();

  const linked = await env.EVIL_DB.prepare(
    "SELECT u.id, u.email, u.display_name, u.picture_url FROM auth_identities i "
    + "JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.provider_subject = ? LIMIT 1"
  ).bind(safeProvider, safeSubject).first();
  if (!linked) throw new Error("Provider identity could not be linked.");
  return linked;
}

export async function signOpaqueState(data, env) {
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify(data)));
  const key = await importHmacKey(env.SESSION_SECRET);
  const signature = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  ));
  return payload + "." + base64UrlEncode(signature);
}

export async function verifyOpaqueState(token, env) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  try {
    const key = await importHmacKey(env.SESSION_SECRET);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[1]),
      new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;
    const data = decodeJsonPart(parts[0]);
    if (!data || Number(data.exp || 0) <= Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function verifyAppleIdentityToken(token, env, expectedNonce) {
  if (typeof token !== "string" || token.length > 12000 || !env.APPLE_CLIENT_ID) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = decodeJsonPart(parts[0]);
    const claims = decodeJsonPart(parts[1]);
    if (header.alg !== "RS256" || !header.kid) return null;

    const keyResponse = await fetch("https://appleid.apple.com/auth/keys", {
      headers: { "Accept": "application/json" }
    });
    if (!keyResponse.ok) return null;
    const keySet = await keyResponse.json();
    const jwk = Array.isArray(keySet.keys) ? keySet.keys.find((key) => key.kid === header.kid) : null;
    if (!jwk) return null;

    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
    if (!verified) return null;

    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== "https://appleid.apple.com" || claims.aud !== env.APPLE_CLIENT_ID) return null;
    if (claims.exp <= now || claims.iat > now + 60 || !claims.sub) return null;

    const expected = String(expectedNonce || "");
    const expectedHash = base64UrlEncode(new Uint8Array(await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(expected)
    )));
    if (!claims.nonce || (claims.nonce !== expected && claims.nonce !== expectedHash)) return null;

    return {
      subject: String(claims.sub).slice(0, 255),
      email: claims.email && claims.email_verified !== "false"
        ? String(claims.email).slice(0, 320).toLowerCase()
        : "",
      displayName: "Apple user",
      pictureUrl: ""
    };
  } catch {
    return null;
  }
}
