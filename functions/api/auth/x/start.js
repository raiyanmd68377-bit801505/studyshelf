import { accountsReady, signOpaqueState } from "../../../_lib/auth.js";
import { json } from "../../../_lib/core.js";

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function onRequestGet({ request, env }) {
  if (!accountsReady(env) || !env.X_CLIENT_ID) {
    return json({ error: "X_AUTH_NOT_CONFIGURED", message: "X sign-in is not configured yet." }, 503);
  }

  const state = crypto.randomUUID() + crypto.randomUUID();
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  )));
  const redirectUri = env.X_REDIRECT_URI || new URL("/api/auth/x/callback", request.url).toString();
  const signedState = await signOpaqueState({
    state,
    verifier,
    exp: Math.floor(Date.now() / 1000) + 600
  }, env);

  const authorize = new URL("https://x.com/i/oauth2/authorize");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", env.X_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("scope", "users.read");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");

  return new Response(null, {
    status: 302,
    headers: {
      "location": authorize.toString(),
      "cache-control": "no-store",
      "set-cookie": "ss_x_state=" + signedState + "; Path=/api/auth/x; HttpOnly; Secure; SameSite=Lax; Max-Age=600"
    }
  });
}
