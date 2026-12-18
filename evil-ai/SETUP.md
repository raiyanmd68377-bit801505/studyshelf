# EVIL AI — current implementation and launch requirements

EVIL AI is a general-purpose StudyShelf tutor with a responsive chat workspace, dark/light mode, browser speech playback, answer feedback, pinned chats, optional live web research, and a Science PDF context selector.

## What's implemented

- `/evil-ai/` — chat workspace.
- `functions/api/chat.js` — chat orchestration, optional PDF retrieval, optional web research, and model generation.
- `functions/api/health.js` — safe configuration status endpoint; it does not expose secret values.
- `functions/api/ingest.js` — protected extracted-PDF-text ingestion.
- `functions/_lib/core.js` — BGE-M3 embeddings, Vectorize retrieval, Cloudflare Web Search API, and model generation.
- `wrangler.toml` — Pages project configuration with the Workers AI binding named `AI`.
- `evil-ai/app.js` and `app.css` — local dark/light preference, browser speech playback, copy answer, local like/dislike state, pinned chat storage, and responsive interface.

## AI model

The default hosted tutor is Google Gemma 4 26B A4B on Cloudflare Workers AI:

`@cf/google/gemma-4-26b-a4b-it`

It is a hosted baseline so general questions can be answered before a custom EVIL AI model is trained and hosted. It is **not** a claim that the custom fine-tuned model has already been trained. When all three private endpoint values are configured, the API prefers the custom model:

- `EVIL_AI_BASE_URL`
- `EVIL_AI_API_KEY`
- `EVIL_AI_MODEL`

Optional override: `EVIL_AI_FALLBACK_MODEL`.

Gemma output is capped at 900 tokens and model thinking mode is disabled for faster regular chat. The model call sets `store: false`.

## Cloudflare Pages configuration

The repository now contains `wrangler.toml` with:

- Pages build output directory: repository root.
- Compatibility date: 2026-12-18.
- Workers AI binding: `AI`.

Cloudflare Pages can read Workers AI bindings from its Wrangler configuration. The Wrangler file becomes the source of truth for the Pages configuration fields it declares. If the Cloudflare project previously had additional bindings or non-default configuration set only in the dashboard, reconcile those with this file before relying on them.

The deployment must complete successfully and `GET /api/health` should report `workersAI: true` and `modelReady: true`. The only definitive functional test is a real request to `POST /api/chat`; a configuration status alone is not an inference test.

## Live web research

The **Live web research** toggle is persisted in this browser. The API also searches automatically for explicit/current/latest research requests. Web results are included as source links in the answer.

The preferred search integration uses `env.AI.websearch()` through Cloudflare AI Gateway with provider `ceramic`. Search requests use the default AI Gateway and require AI Gateway credits or a configured search-provider key. The optional `BRAVE_SEARCH_API_KEY` remains a fallback.

This is server-side search, not connection to the visitor's personal Chrome session. It does not read browser tabs, cookies, passwords or browsing history.

## Browser voice, feedback, and pinned chats

- **Speak** uses the browser's built-in speech synthesis. It does not generate a downloadable voice recording. Voice availability and pronunciation depend on the browser and installed device voices.
- **Like / Not helpful** are local UI feedback markers. They are not transmitted to a server and do not train the model.
- **Pinned chats** are saved in local browser storage on that device, with a maximum of 10 pinned chats and up to 50 messages per chat. Unpinned recent chats remain session-only. Clearing site data removes pinned chats.

## Science PDF retrieval

The Science PDF context ID is `studyshelf-science-scan-v1`. PDF page answers require a Vectorize index and indexed extracted page text.

Create a Vectorize index named `evil-ai-library` with 1024 dimensions and cosine metric, and create metadata indexes:

- `document_id` as string
- `pdf_page` as number

Then add the Vectorize binding named `VECTORIZE` to the Pages configuration, pointing to `evil-ai-library`. The index must exist before binding/deployment.

The protected ingestion endpoint accepts extracted page text, not PDF binary. Scanned/image-only pages need OCR or careful human transcription and review before ingestion; unreadable text must not be guessed. Only ingest material the owner has permission to process and use this way.

The ingestion endpoint needs the encrypted secret `INGEST_SECRET`; send it as `Authorization: Bearer <INGEST_SECRET>`. Never put secrets in browser code, GitHub or chat messages.

## Usage and safeguards

Workers AI currently includes 10,000 Neurons/day on the Free Workers plan. After that, operations stop until the daily reset. On the Paid Workers plan, usage beyond the free allocation is billed at the published Neuron rate. Gemma 4 26B A4B also has published per-token input/output pricing; check Cloudflare's current pricing page before enabling public usage. This is not guaranteed unlimited free inference.

The chat route has a basic best-effort in-memory burst limit of 8 requests per IP per minute. It is not a durable global quota and should not be treated as sufficient abuse protection for a large public launch. Add a persistent rate-limiting service, abuse monitoring and any required access controls before a public rollout.

## Current limitations

- Workers AI binding must be present in the deployed Pages environment.
- PDF retrieval remains unavailable until the Vectorize index is created, bound and populated.
- Web search may return a billing/provider warning until AI Gateway access is configured.
- Chat is not streamed token-by-token.
- Custom EVIL AI fine-tuning and hosting are future work; Gemma 4 is the current baseline.
- Pinned chats are local to one browser/device. No cross-device sync.
