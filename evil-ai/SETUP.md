# EVIL AI — Backend setup

Status: a full dark/light chat workspace, Science PDF side panel, and first backend routes are committed. Cloudflare deployment must still be checked for the current commit. **Chat inference is not live until the Cloudflare bindings/secrets below are configured, Science PDF text is ingested, and the trained model endpoint is connected.**

## What is now in the repository

- `functions/api/health.js` — checks backend configuration without exposing secrets.
- `functions/api/ingest.js` — protected page-text ingestion endpoint. Creates chunks, generates embeddings and upserts them into Vectorize.
- `functions/api/chat.js` — chat orchestration, PDF retrieval, optional Brave web search and model-server call.
- `class-9/science/index.html` + `styles.css` — EVIL AI panel beside the Science PDF, plus a link to the full tutor workspace.
- `evil-ai/index.html`, `evil-ai/app.css`, `evil-ai/app.js` — full chat interface with dark/light mode, session-only recent chats, PDF context selector, web-search toggle, source cards, mobile sidebar and responsive layout.
- `_routes.json` — routes only `/api/*` through Pages Functions so static pages/assets remain on the static delivery path.
- `functions/_lib/core.js` — shared embeddings, chunking, retrieval, web-search and generation helpers.

Cloudflare Pages automatically turns files under `functions/` into server-side routes. `_routes.json` limits Function execution to `/api/*`; the chat UI, stylesheet, scripts and other static pages are served as static assets.

## Endpoints

### GET /api/health

Returns booleans for configured bindings/secrets. It does not reveal key values.

### POST /api/ingest

Requires:

`Authorization: Bearer <INGEST_SECRET>`

JSON shape:

```json
{
  "documentId": "studyshelf-science-scan-v1",
  "title": "Class 9 Science — StudyShelf scan",
  "subject": "Science",
  "chapter": "Cell: The Building Block of Life",
  "sourceUrl": "https://example.org/authorised-source",
  "pages": [
    {
      "pdfPage": 1,
      "printedPage": 8,
      "text": "Extracted page text..."
    }
  ]
}
```

Send at most 40 pages per request. The ingestion endpoint receives **extracted page text**, not the PDF binary. Scanned/image-only PDF pages still need OCR or visual transcription before ingestion; unreadable text must not be guessed.

### POST /api/chat

Example:

```json
{
  "message": "Explain page 2 in easy Hinglish",
  "documentId": "studyshelf-science-scan-v1",
  "pdfPage": 2,
  "useWebSearch": false,
  "history": []
}
```

The chat route uses exact document/page filters when `documentId` and `pdfPage` are supplied. It also detects common page-number phrasing (for example, “explain page 2”). If the question asks for latest/current information or explicitly requests web research, it tries web search and passes retrieved source titles, snippets and URLs to the model. The full chat UI sends the last eight session messages as context; it does not persist chat content after the browser session.

## Cloudflare setup required

In the StudyShelf Pages project, open **Settings → Functions → Bindings** (or the project's bindings settings) and configure:

1. Workers AI binding named `AI`.
2. Vectorize index binding named `VECTORIZE`, pointing to an index named `evil-ai-library`.

Create the Vectorize index with **1024 dimensions** and **cosine** metric, then create metadata indexes:

```bash
npx wrangler vectorize create evil-ai-library --dimensions=1024 --metric=cosine
npx wrangler vectorize create-metadata-index evil-ai-library --property-name=document_id --type=string
npx wrangler vectorize create-metadata-index evil-ai-library --property-name=pdf_page --type=number
```

Use the same index for the production and preview bindings only if that is intentional. Prefer separate preview data for testing.

Add these as encrypted secrets or variables in Cloudflare Pages **Settings → Variables and Secrets**:

- `INGEST_SECRET` — long random secret used only by the ingestion owner.
- `EVIL_AI_BASE_URL` — base URL of the private OpenAI-compatible model server, normally ending in `/v1`.
- `EVIL_AI_API_KEY` — private model-server API key.
- `EVIL_AI_MODEL` — model identifier served by the endpoint.
- `BRAVE_SEARCH_API_KEY` — optional secret for live web research.

Do not put any of these values in HTML, JavaScript served to the browser, GitHub, screenshots, or chat messages. Never commit real credentials.

The base model and future trained adapter are not hosted by this repository. Once the user trains the EVIL AI adapter, it must be deployed to a compatible inference server. Configure the server's OpenAI-compatible base URL, key and model ID above.

## Current model/service choices

- Embeddings: Cloudflare Workers AI `@cf/baai/bge-m3`, for multilingual English/Hindi/Hinglish retrieval.
- Vector storage: Cloudflare Vectorize, 1024 dimensions, cosine.
- Generation: private OpenAI-compatible endpoint reserved for the fine-tuned EVIL AI model.
- Web search: Brave Search API, optional until a key is configured.
- Initial candidate reranking: lightweight lexical score over vector candidates. A dedicated cross-encoder reranker is a later measured upgrade; it is not implemented in this first backend commit.

Workers AI embedding pricing is usage-based. Check Cloudflare's current plan and usage before enabling it for public traffic. Brave Search may also require a paid plan/key. Do not promise unlimited free usage.

## Performance and interface notes

- The dedicated tutor page is `/evil-ai/` and is linked from the main StudyShelf navigation.
- Dark/light theme preference is saved locally; chat messages and recent-chat entries are held in page memory only.
- The frontend uses plain HTML, CSS and JavaScript, with no remote UI framework or external icon/font package.
- `_routes.json` includes only `/api/*`, keeping static page and asset requests away from Functions execution.
- The current API waits for a complete model response; streaming output is a future optimization once the final model server is selected.

## Important limitation

This implementation does not yet include:
- PDF binary upload/OCR,
- a configured Vectorize index or Workers AI binding,
- a configured web-search key,
- a deployed trained language-model endpoint,
- rate limiting or user authentication for public chat.

Do not advertise EVIL AI as live until those items are configured and tested. Keep ingestion protected by `INGEST_SECRET`. Add rate limiting and abuse controls before public student use.
