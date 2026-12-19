import { accountsReady, getSessionUser, sameOrigin } from "../_lib/auth.js";
import { json } from "../_lib/core.js";

export async function onRequestGet({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  const result = await env.EVIL_DB.prepare(
    "SELECT id, title, pinned, created_at, updated_at FROM chats "
    + "WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC LIMIT 100"
  ).bind(user.id).all();

  return json({ chats: result.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  const count = await env.EVIL_DB.prepare(
    "SELECT COUNT(*) AS count FROM chats WHERE user_id = ?"
  ).bind(user.id).first();
  if (Number(count?.count || 0) >= 100) {
    return json({ error: "CHAT_LIMIT_REACHED", message: "Delete an old chat before creating another one." }, 429);
  }

  const id = crypto.randomUUID();
  await env.EVIL_DB.prepare(
    "INSERT INTO chats (id, user_id, title, pinned, created_at, updated_at) "
    + "VALUES (?, ?, 'New chat', 0, unixepoch(), unixepoch())"
  ).bind(id, user.id).run();

  return json({ id, title: "New chat", pinned: false }, 201);
}
