import { accountsReady, getCookie, sameOrigin, verifyGoogleCredential, sessionCookie, createOrGetProviderUser } from "../../_lib/auth.js";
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

  const googleNonce = getCookie(request, "ss_google_nonce");
  if (!googleNonce) return json({ error: "GOOGLE_NONCE_MISSING" }, 403);

  const identity = await verifyGoogleCredential(body.credential, env, googleNonce);
  if (!identity) return json({ error: "GOOGLE_TOKEN_INVALID" }, 401);

  let user;
  try {
    user = await createOrGetProviderUser(env, "google", identity.googleSub, {
      email: identity.email,
      displayName: identity.displayName,
      pictureUrl: identity.pictureUrl
    });
  } catch {
    return json({ error: "ACCOUNT_CREATE_FAILED" }, 500);
  }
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
      "set-cookie": [
        await sessionCookie(user.id, env),
        "ss_google_csrf=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
        "ss_google_nonce=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"
      ]
    }
  });
  response.headers.delete("set-cookie");
  response.headers.append("set-cookie", await sessionCookie(user.id, env));
  response.headers.append("set-cookie", "ss_google_csrf=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0");
  response.headers.append("set-cookie", "ss_google_nonce=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0");
  return response;
}
