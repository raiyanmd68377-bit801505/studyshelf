import { accountsReady, getSessionUser, sameOrigin } from "../../_lib/auth.js";
import { json } from "../../_lib/core.js";

async function ownedChat(env, id, userId) {
  return env.EVIL_DB.prepare(
    "SELECT id, title, pinned, created_at, updated_at FROM chats WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, userId).first();
}

export async function onRequestGet({ request, env, params }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  const id = String(params.id || "").slice(0, 80);
  const chat = await ownedChat(env, id, user.id);
  if (!chat) return json({ error: "CHAT_NOT_FOUND" }, 404);

  const result = await env.EVIL_DB.prepare(
    "SELECT id, role, content, sources_json, created_at FROM messages "
    + "WHERE chat_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 500"
  ).bind(id, user.id).all();

  const messages = (result.results || []).map((row) => ({
    id: row.id,
    role: row.role,
    content: row.content,
    sources: safeSources(row.sources_json),
    feedback: null
  }));

  return json({ chat, messages });
}

function safeSources(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export async function onRequestPatch({ request, env, params }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  const body = await request.json().catch(() => null);
  if (!body || typeof body.pinned !== "boolean") return json({ error: "INVALID_REQUEST" }, 400);

  const id = String(params.id || "").slice(0, 80);
  const result = await env.EVIL_DB.prepare(
    "UPDATE chats SET pinned = ?, updated_at = unixepoch() WHERE id = ? AND user_id = ?"
  ).bind(body.pinned ? 1 : 0, id, user.id).run();

  if (!result.meta?.changes) return json({ error: "CHAT_NOT_FOUND" }, 404);
  return json({ ok: true, pinned: body.pinned });
}

export async function onRequestDelete({ request, env, params }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  const id = String(params.id || "").slice(0, 80);
  const result = await env.EVIL_DB.prepare(
    "DELETE FROM chats WHERE id = ? AND user_id = ?"
  ).bind(id, user.id).run();

  if (!result.meta?.changes) return json({ error: "CHAT_NOT_FOUND" }, 404);
  return json({ ok: true });
}
