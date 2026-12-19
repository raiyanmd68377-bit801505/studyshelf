import { accountStoreReady, accountsReady } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestGet({ request, env }) {
  const storeReady = accountStoreReady(env);
  const providers = {
    google: Boolean(env.GOOGLE_CLIENT_ID),
    apple: Boolean(env.APPLE_CLIENT_ID),
    x: Boolean(env.X_CLIENT_ID)
  };
  const enabled = accountsReady(env);
  const csrfToken = enabled && providers.google ? crypto.randomUUID() + crypto.randomUUID() : "";
  const googleNonce = enabled && providers.google ? crypto.randomUUID() + "-" + crypto.randomUUID() : "";

  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  if (csrfToken) {
    headers.append(
      "set-cookie",
      "ss_google_csrf=" + csrfToken + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=600"
    );
    headers.append(
      "set-cookie",
      "ss_google_nonce=" + googleNonce + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=600"
    );
  }

  return new Response(JSON.stringify({
    enabled,
    storageReady: storeReady,
    origin: new URL(request.url).origin,
    providers,
    clientId: enabled && providers.google ? env.GOOGLE_CLIENT_ID : null,
    csrfToken,
    nonce: googleNonce,
    message: enabled
      ? "Configured sign-in providers are available."
      : "Sign-in is not active. Provider credentials, account storage and adult/privacy review must be completed first."
  }), { headers });
}
