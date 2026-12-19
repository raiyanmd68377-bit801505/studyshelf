import { accountsReady, getSessionUser, sameOrigin, expiredSessionCookie } from "../../_lib/auth.js";
import { json, stableId } from "../../_lib/core.js";

export async function onRequestDelete({ request, env }) {
  if (!accountsReady(env)) return json({ error: "AUTH_SETUP_REQUIRED" }, 503);
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: "AUTH_REQUIRED" }, 401);

  // Remove every squad's privacy-minimized metrics before deleting the account.
  // Also clean up legacy single-squad metrics created by the earlier team version.
  try {
    const teamTypes = ["study", "research", "builder"];
    const teamIds = await Promise.all([
      ...teamTypes.map((teamType) => stableId("studyshelf-agent-team-v2:" + user.id + ":" + teamType)),
      stableId("studyshelf-agent-team-v1:" + user.id)
    ]);
    await env.EVIL_DB.batch(teamIds.map((teamId) =>
      env.EVIL_DB.prepare("DELETE FROM agent_team_metrics WHERE team_id = ?").bind(teamId)
    ));
    await env.EVIL_DB.batch(teamIds.map((teamId) =>
      env.EVIL_DB.prepare("DELETE FROM agent_model_metrics WHERE team_id = ?").bind(teamId)
    ));
  } catch {
    // No team metrics exist for this account yet.
  }

  try {
    await env.EVIL_DB.prepare("DELETE FROM agent_memories WHERE user_id = ?").bind(user.id).run();
  } catch {
    // No saved memories exist for this account yet.
  }

  // Explicit deletes keep account cleanup reliable even if a database is imported
  // without its foreign-key enforcement settings.
  await env.EVIL_DB.batch([
    env.EVIL_DB.prepare("DELETE FROM messages WHERE user_id = ?").bind(user.id),
    env.EVIL_DB.prepare("DELETE FROM chats WHERE user_id = ?").bind(user.id),
    env.EVIL_DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id)
  ]);

  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": expiredSessionCookie()
    }
  });
}
