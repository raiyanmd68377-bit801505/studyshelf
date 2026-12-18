import { json } from "../_lib/core.js";

export async function onRequestGet({ env }) {
  const configured = {
    workersAI: Boolean(env.AI),
    vectorize: Boolean(env.VECTORIZE),
    modelEndpoint: Boolean(env.EVIL_AI_BASE_URL && env.EVIL_AI_MODEL && env.EVIL_AI_API_KEY),
    webSearch: Boolean(env.BRAVE_SEARCH_API_KEY),
    ingestionSecret: Boolean(env.INGEST_SECRET)
  };

  return json({
    service: "EVIL AI",
    version: "0.1.0",
    status: configured.workersAI && configured.vectorize ? "backend_configured" : "setup_required",
    configured,
    note: "This endpoint reports configuration only; it does not claim that model inference is ready."
  });
}
