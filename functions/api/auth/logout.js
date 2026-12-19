import { expiredSessionCookie, sameOrigin } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestPost({ request }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": expiredSessionCookie()
    }
  });
}
