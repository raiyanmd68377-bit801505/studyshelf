import { accountsReady, getSessionUser, sameOrigin, expiredSessionCookie } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestDelete({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  await env.EVIL_DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();

  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": expiredSessionCookie()
    }
  });
}
