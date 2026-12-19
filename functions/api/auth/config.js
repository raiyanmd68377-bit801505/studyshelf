import { accountsReady } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestGet({ env }) {
  const enabled = accountsReady(env);
  return json({
    enabled,
    clientId: enabled ? env.GOOGLE_CLIENT_ID : null,
    message: enabled
      ? "Google sign-in is ready."
      : "Secure account sign-in is not enabled yet. Database, Google sign-in and adult review setup are required."
  });
}
