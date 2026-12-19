import { accountsReady } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestGet({ env }) {
  const enabled = accountsReady(env);
  if (!enabled) {
    return json({
      enabled: false,
      clientId: null,
      message: "Secure account sign-in is not enabled yet. Database, Google sign-in and adult review setup are required."
    });
  }

  // Double-submit CSRF cookie: readable token is returned once to this same-origin page,
  // while the matching cookie is HttpOnly and sent automatically with its login request.
  const csrfToken = crypto.randomUUID() + crypto.randomUUID();
  return new Response(JSON.stringify({
    enabled: true,
    clientId: env.GOOGLE_CLIENT_ID,
    csrfToken,
    message: "Google sign-in is ready."
  }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": "ss_google_csrf=" + csrfToken + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=600"
    }
  });
}
