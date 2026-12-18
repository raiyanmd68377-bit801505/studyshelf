import { json } from "../_lib/core.js";

const DEFAULT_GENERATION_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export async function onRequestGet({ env }) {
  const workersAI = Boolean(env.AI && typeof env.AI.run === "function");
  const modelEndpoint = Boolean(env.EVIL_AI_BASE_URL && env.EVIL_AI_MODEL && env.EVIL_AI_API_KEY);
  const webSearchApi = Boolean(env.AI && typeof env.AI.websearch === "function");
  const configured = {
    workersAI,
    vectorize: Boolean(env.VECTORIZE),
    modelEndpoint,
    modelReady: modelEndpoint || workersAI,
    generationModel: modelEndpoint
      ? env.EVIL_AI_MODEL
      : workersAI
        ? (env.EVIL_AI_FALLBACK_MODEL || DEFAULT_GENERATION_MODEL)
        : null,
    webSearchApi,
    webSearch: webSearchApi || Boolean(env.BRAVE_SEARCH_API_KEY),
    webSearchBilling: webSearchApi ? "AI Gateway credits or a provider key required" : null,
    ingestionSecret: Boolean(env.INGEST_SECRET),
    pdfReady: workersAI && Boolean(env.VECTORIZE)
  };

  return json({
    service: "EVIL AI",
    version: "0.2.0",
    status: configured.modelReady ? "chat_ready" : "setup_required",
    configured,
    note: "Configuration status only. A live inference request and an indexed PDF must still be tested."
  });
}
