import { accountsReady, getSessionUser, sameOrigin } from "../_lib/auth.js";
import { cleanText, json } from "../_lib/core.js";

async function ensureMemoryTable(env) {
  await env.EVIL_DB.prepare(
    "CREATE TABLE IF NOT EXISTS agent_memories (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)"
  ).run();
}

function safeMemoryText(value) {
  const text = cleanText(value, 360);
  if (text.length < 4) return "";
  const blocked = [
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
    /\b\d{10,12}\b/,
    /\b(password|passcode|one.time.password|otp|api key|secret key|access token|refresh token|aadhaar|pan number|bank account)\b/i
  ];
  if (blocked.some((pattern) => pattern.test(text))) return "";
  return text;
}

async function getUser(request, env) {
  if (!accountsReady(env)) return null;
  return await getSessionUser(request, env);
}

export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);
  try {
    await ensureMemoryTable(env);
    const result = await env.EVIL_DB.prepare(
      "SELECT id, content, created_at FROM agent_memories WHERE user_id = ? ORDER BY created_at DESC LIMIT 12"
    ).bind(user.id).all();
    return json({
      memories: (result.results || []).map((item) => ({
        id: item.id,
        content: item.content,
        createdAt: Number(item.created_at || 0)
      }))
    });
  } catch {
    return json({ error: "MEMORY_UNAVAILABLE", message: "Private memory is temporarily unavailable." }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);
  const body = await request.json().catch(() => null);
  const content = safeMemoryText(body?.content);
  if (!content) {
    return json({
      error: "MEMORY_TEXT_NOT_ALLOWED",
      message: "Save a short project note or assistant preference. Do not save emails, phone numbers, passwords, tokens or sensitive personal details."
    }, 400);
  }

  try {
    await ensureMemoryTable(env);
    const count = await env.EVIL_DB.prepare(
      "SELECT COUNT(*) AS total FROM agent_memories WHERE user_id = ?"
    ).bind(user.id).first();
    if (Number(count?.total || 0) >= 12) {
      return json({ error: "MEMORY_LIMIT", message: "Memory is full. Delete an old note before saving another." }, 409);
    }

    const id = crypto.randomUUID();
    const createdAt = Math.floor(Date.now() / 1000);
    await env.EVIL_DB.prepare(
      "INSERT INTO agent_memories (id, user_id, content, created_at) VALUES (?, ?, ?, ?)"
    ).bind(id, user.id, content, createdAt).run();

    return json({ saved: true, memory: { id, content, createdAt } }, 201);
  } catch {
    return json({ error: "MEMORY_SAVE_FAILED", message: "The memory note could not be saved." }, 503);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);
  const body = await request.json().catch(() => null);
  const id = cleanText(body?.id, 80);
  if (!id) return json({ error: "MEMORY_ID_REQUIRED" }, 400);

  try {
    await ensureMemoryTable(env);
    const result = await env.EVIL_DB.prepare(
      "DELETE FROM agent_memories WHERE id = ? AND user_id = ?"
    ).bind(id, user.id).run();
    return json({ deleted: Number(result?.meta?.changes || 0) > 0 });
  } catch {
    return json({ error: "MEMORY_DELETE_FAILED", message: "The memory note could not be deleted." }, 503);
  }
}
