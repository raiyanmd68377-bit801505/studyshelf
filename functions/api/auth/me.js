import { accountsReady, getSessionUser } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

export async function onRequestGet({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  const user = await getSessionUser(request, env);
  if (!user) return json({ authenticated: false }, 401);
  return json({
    authenticated: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.display_name,
      picture: user.picture_url
    }
  });
}
