import { accountsReady, getCookie, sameOrigin, verifyGoogleCredential, sessionCookie } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestPost({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);

  const body = await request.json().catch(() => null);
  if (!body || typeof body.csrfToken !== "string"
      || !body.csrfToken
      || getCookie(request, "ss_google_csrf") !== body.csrfToken) {
    return json({ error: "CSRF_CHECK_FAILED" }, 403);
  }

  const identity = await verifyGoogleCredential(body.credential, env);
  if (!identity) return json({ error: "GOOGLE_TOKEN_INVALID" }, 401);

  const id = crypto.randomUUID();
  await env.EVIL_DB.prepare(
    "INSERT INTO users (id, google_sub, email, display_name, picture_url, created_at, updated_at) "
    + "VALUES (?, ?, ?, ?, ?, unixepoch(), unixepoch()) "
    + "ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, "
    + "display_name = excluded.display_name, picture_url = excluded.picture_url, updated_at = unixepoch()"
  ).bind(id, identity.googleSub, identity.email, identity.displayName, identity.pictureUrl).run();

  const user = await env.EVIL_DB.prepare(
    "SELECT id, email, display_name, picture_url FROM users WHERE google_sub = ? LIMIT 1"
  ).bind(identity.googleSub).first();

  if (!user) return json({ error: "ACCOUNT_CREATE_FAILED" }, 500);

  return new Response(JSON.stringify({
    user: {
      id: user.id,
      email: user.email,
      name: user.display_name,
      picture: user.picture_url
    }
  }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": await sessionCookie(user.id, env)
    }
  });
}
