import { accountsReady } from "../../../_lib/auth.js";
import { json } from "../../../_lib/core.js";

export async function onRequestGet({ env }) {
  if (!accountsReady(env) || !env.APPLE_CLIENT_ID) {
    return json({ enabled: false }, 503);
  }

  const nonce = crypto.randomUUID() + "-" + crypto.randomUUID();
  const state = crypto.randomUUID() + "-" + crypto.randomUUID();
  const redirectUri = env.APPLE_REDIRECT_URI || "https://studyshelf-8el.pages.dev/evil-ai/";
  const response = new Response(JSON.stringify({
    enabled: true,
    clientId: env.APPLE_CLIENT_ID,
    redirectUri,
    nonce,
    state
  }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
  response.headers.append("set-cookie", "ss_apple_nonce=" + nonce + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600");
  response.headers.append("set-cookie", "ss_apple_state=" + state + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600");
  return response;
}
