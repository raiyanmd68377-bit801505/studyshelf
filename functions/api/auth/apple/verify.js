import {
  accountsReady,
  getCookie,
  sameOrigin,
  verifyAppleIdentityToken,
  createOrGetProviderUser,
  sessionCookie
} from "../../../_lib/auth.js";
import { json } from "../../../_lib/core.js";

export async function onRequestPost({ request, env }) {
  if (!accountsReady(env) || !env.APPLE_CLIENT_ID) {
    return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  }
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);

  const nonce = getCookie(request, "ss_apple_nonce");
  const savedState = getCookie(request, "ss_apple_state");
  if (!nonce || !savedState) return json({ error: "APPLE_NONCE_MISSING" }, 403);

  const body = await request.json().catch(() => null);
  if (!body || body.state !== savedState) return json({ error: "APPLE_STATE_INVALID" }, 403);
  const identity = await verifyAppleIdentityToken(body?.identityToken, env, nonce);
  if (!identity) return json({ error: "APPLE_TOKEN_INVALID" }, 401);

  const name = body?.user?.name;
  const first = typeof name?.firstName === "string" ? name.firstName.trim() : "";
  const last = typeof name?.lastName === "string" ? name.lastName.trim() : "";
  if (first || last) identity.displayName = (first + " " + last).trim().slice(0, 120);

  let user;
  try {
    user = await createOrGetProviderUser(env, "apple", identity.subject, identity);
  } catch {
    return json({ error: "ACCOUNT_CREATE_FAILED" }, 500);
  }
  if (!user) return json({ error: "ACCOUNT_CREATE_FAILED" }, 500);

  const response = new Response(JSON.stringify({
    user: { id: user.id, email: user.email, name: user.display_name, picture: user.picture_url }
  }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": await sessionCookie(user.id, env)
    }
  });
  response.headers.append("set-cookie", "ss_apple_nonce=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  response.headers.append("set-cookie", "ss_apple_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  return response;
}
