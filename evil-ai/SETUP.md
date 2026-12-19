# EVIL AI — current implementation and launch requirements

EVIL AI is the general-purpose StudyShelf tutor. It includes a responsive workspace, dark/light mode, browser voice input and answer playback, full-chat pinning, searchable chat history, feedback buttons, follow-up controls, study tools, conversation export, optional web research, and PDF context.

## Implemented interface

- **Voice input:** microphone button uses the browser Speech Recognition API. Choose Hindi/Hinglish or English before speaking. Browser support and microphone permission are required.
- **Speak answer:** uses built-in browser speech synthesis. Voice availability and pronunciation depend on the device and browser.
- **Pin entire chat:** the top bar or chat-list pin button pins the whole conversation, not an individual message. Pinned state and conversations are saved to the signed-in user's account in D1 and are available again when that account signs in on another device.
- **Search chats:** searches conversation titles and message text from the signed-in user's saved chats.
- **Like / Dislike:** local feedback markers only; they are not uploaded to a server and do not train the model.
- **Regenerate / follow-ups:** regenerate the last answer, explain it more simply, give an example, or make it step by step.
- **Study tools:** Quiz me, Flashcards, and Summary send a guided prompt using the current conversation context.
- **Export:** Export TXT downloads the current conversation and its source links as text. Save PDF opens the browser print dialog; choose the browser's Save as PDF option.
- **Themes:** dark/light selection is stored locally in the browser.

## PDF upload

The upload control uses Mozilla PDF.js `6.5.438` in the browser to extract selectable text. The feature currently accepts PDFs up to 15 MB and 150 pages. It keeps extracted page text in the current tab's memory and sends only the most relevant page excerpts with the user's question. It does not store the original PDF on the server.

When the user asks about a specific page, the client sends that page's text. For general questions about the uploaded file, it selects up to four relevant pages. The backend validates and bounds the supplied text before passing it to the model.

**Scanned/image-only PDFs are not OCR'd yet.** If PDF.js cannot extract selectable text, the page asks the user to use a text-based PDF or wait for an OCR feature. Do not claim scanned files are supported until an OCR path is implemented and tested. Large documents outside current limits must be split into smaller parts.

Science's existing document selector still uses the separate Vectorize/RAG pipeline. Upload PDF is a convenient one-session route and does not add the uploaded file to the persistent StudyShelf library.

## AI model and identity

Raiyan initiated and owns the StudyShelf EVIL AI project. Its application and tutor experience were developed with ChatGPT's assistance. The underlying model currently used for replies is Google Gemma 4; Google created that base model, and Cloudflare Workers AI hosts it. The custom EVIL AI fine-tune has not yet been trained or deployed.

The default hosted tutor is Google Gemma 4 26B A4B on Cloudflare Workers AI:

`@cf/google/gemma-4-26b-a4b-it`

The system instructions distinguish the creator of the StudyShelf EVIL AI application from the maker of its base model. When asked who created it, EVIL AI should say that Raiyan built the StudyShelf EVIL AI tutor and that its current underlying Gemma 4 model was created by Google and is hosted through Cloudflare Workers AI. This is not a claim that the custom EVIL AI fine-tune has already been trained.

When all three private endpoint values are configured, the API prefers the custom model:

- `EVIL_AI_BASE_URL`
- `EVIL_AI_API_KEY`
- `EVIL_AI_MODEL`

Optional model override: `EVIL_AI_FALLBACK_MODEL`.

The hosted Gemma response is capped at 900 tokens and thinking mode is disabled for regular chat. The model call sets `store: false`. The chat endpoint is not streamed token-by-token.

## Backend and deployment

- `/api/chat` — chat orchestration, optional PDF retrieval, uploaded-PDF text context, optional web research, and model generation.
- `/api/health` — reports configured services without revealing secret values; it is a configuration check, not a live inference test.
- `/api/ingest` — protected extracted-text ingestion for the persistent PDF retrieval index.
- `functions/_lib/core.js` — BGE-M3 embeddings, Vectorize retrieval, Cloudflare Web Search API, and generation.
- `wrangler.toml` — Pages output directory and Workers AI binding named `AI`.
- `_routes.json` — only `/api/*` goes through Pages Functions.

Cloudflare Pages must finish a successful deployment with the Wrangler `AI` binding available to Functions. Check `GET /api/health` for `workersAI: true` and `modelReady: true`; then verify a real request to `POST /api/chat`. A deployment check or health configuration flag alone does not prove model inference works.

## Live web research

The **Live web research** toggle is remembered in this browser. The API also attempts search for clearly current/latest/search requests. Web results are supplied as numbered context and returned source links.

The preferred integration uses `env.AI.websearch()` through Cloudflare AI Gateway with provider `ceramic`. Search requests use the default gateway and require AI Gateway credits or a provider key configured on the gateway. The optional `BRAVE_SEARCH_API_KEY` remains a fallback.

This is server-side search, not a connection to a visitor's personal Chrome session. It does not read browser tabs, cookies, passwords, or browsing history.

## Persistent PDF retrieval

The Science PDF context ID is `studyshelf-science-scan-v1`. For the indexed-document path, create a Vectorize index named `evil-ai-library` with 1024 dimensions and cosine metric, and create metadata indexes:

- `document_id` as string
- `pdf_page` as number

Then configure the Vectorize binding named `VECTORIZE` to point to `evil-ai-library`.

The protected ingestion endpoint accepts extracted page text, not PDF binary. Scanned/image-only pages need OCR or careful human transcription and review before ingestion. Only ingest material that the owner has permission to process and use.

Ingestion requires the encrypted secret `INGEST_SECRET`; send it as `Authorization: Bearer <INGEST_SECRET>`. Never put secrets in browser code, GitHub, screenshots or chat messages.

## Live Class Manager (owner only)

The class schedule is stored in the D1 database and is shown to students after their referral unlock. Class create, update and delete actions require a valid EVIL AI session whose email matches the encrypted Production secret `LIVE_CLASS_ADMIN_EMAIL`. Set this secret in the StudyShelf Pages project's runtime **Variables and Secrets** settings (the left-side project Settings item, not the separate Build configuration variables table), choose Secret/encrypt, and set its value to the owner's Google sign-in email. Do not put the email in GitHub code or a public build variable. After saving the secret, trigger a new Production deployment. The public status endpoint `GET /api/live-classes` should return `canManage: true` for the owner session and `canManage: false` for ordinary students. Never expose the manager controls to ordinary accounts; API authorization remains mandatory even when the button is hidden.

## Safety, usage and privacy

- The chat route has a best-effort in-memory burst limit of 8 requests per IP per minute. This is not a durable global quota or enough abuse protection for a large public launch.
- Like/dislike is local and is not used for training.
- Pinned conversations are stored in the visitor's local browser only; clearing site data removes them.
- Uploaded PDF text stays in the current tab memory and relevant excerpts are sent with a question. Do not upload confidential or sensitive documents.
- Add durable rate limiting, abuse monitoring, and appropriate access controls before a broad public rollout.
- Do not enable paid billing or AI Gateway credits without the account owner's/guardian's approval.

Workers AI has usage allowances and usage-based charges above applicable free allocations. Gemma 4 also has published token pricing; it is not unlimited free inference. Review Cloudflare's current pricing before public use.

## Known limitations

- OCR for scanned PDFs is not implemented.
- Uploaded PDF content is one-session context, not permanently indexed in Vectorize.
- Pinned chat history is device/browser local, with a 10-chat cap.
- Live web search may warn until AI Gateway credits or a provider key is configured.
- The custom EVIL AI fine-tune still needs to be trained, evaluated, and hosted; Gemma 4 is the present baseline.
- Chat response streaming is not enabled.
