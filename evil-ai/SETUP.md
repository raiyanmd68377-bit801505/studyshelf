# EVIL AI — Current backend and launch state

EVIL AI has a responsive chat workspace with dark/light mode, session-only chat history, Science PDF context selection, source links, and a persistent Live web research control.

## What the backend now supports

- `POST /api/chat` — tutor orchestration, optional PDF retrieval, optional live web research, and answer generation.
- `GET /api/health` — reports whether the AI, PDF retrieval, model and web-search connections are configured. It reports configuration only; it does not replace a real inference test.
- `POST /api/ingest` — protected endpoint for extracted PDF page text.
- `functions/_lib/core.js` — multilingual BGE-M3 embeddings, Vectorize retrieval, Cloudflare Web Search API, and model generation.

## Model choice

The default hosted tutor is Google Gemma 4 26B A4B on Cloudflare Workers AI:

`@cf/google/gemma-4-26b-a4b-it`

It is a hosted baseline so general tutoring can work before the user's own EVIL AI fine-tune is trained and deployed. It does **not** mean the custom EVIL AI adapter has already been trained. If all three custom endpoint values are supplied, the server prefers that custom model:

- `EVIL_AI_BASE_URL`
- `EVIL_AI_API_KEY`
- `EVIL_AI_MODEL`

Without them, generation uses the Cloudflare AI binding named `AI` and the default Gemma 4 model. The optional `EVIL_AI_FALLBACK_MODEL` variable can override the default model ID.

## Live web research vs connecting a personal browser

The UI has a **Live web research** toggle. It remembers the user's choice in local browser storage. The backend also attempts web research for clearly current/latest/search requests. Search results are returned as source links so the user can inspect the original pages.

This is server-side web search; it does not connect to or control the user's personal Chrome session, read private tabs, cookies, passwords, or browsing history.

The default provider is Cloudflare Web Search API through `env.AI.websearch()`, using the account's `default` AI Gateway. Cloudflare requires AI Gateway credits or a search-provider API key stored on that gateway. The optional `BRAVE_SEARCH_API_KEY` remains as a compatibility fallback, but is not required when the Cloudflare Web Search API is available.

## Required Cloudflare account bindings

The project is still hosted as Cloudflare Pages. In the Cloudflare dashboard, open the StudyShelf Pages project and configure bindings for both Production and Preview environments as appropriate:

1. Add a **Workers AI** binding named `AI`.
2. Create a Vectorize index named `evil-ai-library` with 1024 dimensions and cosine metric.
3. Add Vectorize metadata indexes:
   - `document_id` as string
   - `pdf_page` as number
4. Add a Vectorize binding named `VECTORIZE` that points to `evil-ai-library`.
5. Redeploy after adding bindings.

The `AI` binding enables hosted chat generation and embeddings. Cloudflare Web Search also uses `AI`, but actual searches require AI Gateway credits or a provider key on the default gateway. Search can therefore be available in code but still report a billing/provider configuration warning at runtime.

Cloudflare Pages Functions bindings are attached in the project dashboard and only take effect after redeployment. This repository connection can update source files, but it does not grant access to the user's Cloudflare account settings.

## PDF indexing

The Science PDF selector in the UI is `studyshelf-science-scan-v1`. It will produce grounded PDF-page answers only after its extracted page text is sent to `POST /api/ingest` and Vectorize has indexed the chunks.

The ingestion endpoint accepts extracted text, not raw PDF bytes. Scanned/image-only pages need OCR or human transcription and a quality check before indexing. Do not guess unreadable text. Only index content for which the user has permission to process and use in this way.

Ingestion requires the encrypted Cloudflare secret:

- `INGEST_SECRET` — a long random secret used by the ingestion owner.

Request authentication uses `Authorization: Bearer <INGEST_SECRET>`. Never put secrets in browser JavaScript, GitHub, screenshots or chat messages.

## Operational safeguards and current limitations

- Recent chats are kept in the current tab session only; they are not yet synced across devices.
- The model API currently waits for a complete answer; token-by-token streaming is not enabled.
- Add Cloudflare rate limiting and abuse controls before making the public chat widely available.
- Verify every live response and citation; model output can still be wrong.
- A custom trained EVIL AI model will replace the hosted Gemma 4 baseline only after the adapter is trained, evaluated and deployed to a compatible private inference endpoint.
