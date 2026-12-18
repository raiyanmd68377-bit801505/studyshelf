# EVIL AI — RAG + Tutor Model Architecture

Status: design baseline for the first working MVP. This document is a blueprint, not a claim that the AI backend is already deployed.

## Product goal

EVIL AI is StudyShelf's all-purpose study assistant. A student may ask:
- "Explain page 2 of this PDF."
- "Explain diffusion in easy Hinglish."
- "Search the web and explain the latest information."
- "Give me an example, diagram, or quiz."
- Follow-up questions that depend on the previous answer.

The system must route the question to the right source instead of pretending the model already knows every document or current fact.

## 1. Main model

- First candidate: `Qwen/Qwen3.5-4B` (the post-trained/instruct checkpoint, not the `-Base` checkpoint).
- Fine-tuning: supervised fine-tuning (SFT) with bf16 LoRA using Unsloth + TRL/PEFT.
- Do not start with 4-bit QLoRA for Qwen3.5: the current Unsloth Qwen3.5 guide explicitly advises against it because of quantization differences.
- Keep the base model frozen; save the trained adapter separately.
- The adapter teaches EVIL AI's response style, tutoring behaviour, format, uncertainty handling, and tool-use conventions. It is not the database for all textbook facts or current news.

Model references:
- https://huggingface.co/Qwen/Qwen3.5-4B
- https://unsloth.ai/docs/models/qwen3.5/fine-tune

## 2. RAG retrieval models

- Embeddings: `Qwen/Qwen3-Embedding-0.6B`, start with 1024 dimensions.
- Reranker: `Qwen/Qwen3-Reranker-0.6B`.
- These Qwen3 retrieval models support multilingual retrieval across 100+ languages; the embedding model has a 32K token sequence length and supports 1024 dimensions.
- Vector store: Cloudflare Vectorize, using a 1024-dimensional index. Keep a provider-neutral storage interface so the vector store can be swapped later.
- Lexical search: keep a keyword index alongside vector search; merge vector and keyword results with Reciprocal Rank Fusion (RRF), then rerank.

References:
- https://qwenlm.github.io/blog/qwen3-embedding/
- https://developers.cloudflare.com/vectorize/platform/limits/
- https://developers.cloudflare.com/vectorize/platform/pricing/

## 3. Document ingestion

For every allowed PDF/document:
1. Save a stable document ID, title, subject, chapter, and version.
2. Extract text page by page. Preserve the original PDF page number and printed page number separately.
3. For image-only/scanned pages, use OCR and/or page-image understanding. Do not silently invent unreadable text.
4. Store page-level records as well as smaller text chunks.
5. Split normal prose into approximately 450-token chunks with approximately 80-token overlap as a starting point. Tune after retrieval tests.
6. Attach metadata to every record: document_id, document_title, subject, chapter, pdf_page, printed_page (when known), chunk_id, source_url, and permission/source notes.
7. Only ingest materials that are authorised for this use. Public website-sharing permission does not automatically grant model-training permission.

### Exact page requests

When a student asks "explain page 2":
- Resolve which PDF/document is currently selected.
- Retrieve the exact PDF page 2 record and its page image/text.
- Pass that page content to the model.
- Cite the PDF title and page in the answer.
- If page 2 cannot be read clearly, say so and ask for a clearer source rather than guessing.

Do not rely only on vector similarity for explicit page-number requests.

## 4. Question routing

1. PDF/page question -> exact document/page retrieval.
2. Chapter/concept question -> hybrid retrieval across the selected chapter or relevant library materials.
3. Current/general web question -> web-search provider, collect source title, URL, publication date and retrieved text.
4. Mixed question -> retrieve PDF context and web sources separately, then combine with clear labels.
5. Conversation follow-up -> pass a short, relevant conversation summary; do not retrieve unrelated past chats.

The web-search provider is deliberately an adapter/interface at this stage. A search provider and its terms/API key must be chosen and configured before public launch. Never put secret keys in browser HTML or GitHub.

## 5. Retrieval pipeline

Starting values for the first evaluation pass:
- Vector candidates: 30
- Keyword candidates: 30
- Merge: RRF (constant 60)
- Rerank merged candidates with Qwen3-Reranker-0.6B
- Final context: top 6 chunks, with source metadata
- Keep the exact requested page when the question names a page number.

These are starting values, not universal optimal settings. Evaluate retrieval recall, citation correctness, latency, and answer quality before changing them. A broad-candidate -> merge -> rerank -> top 5-10 pattern is recommended in Microsoft's RAG retrieval guidance:
https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/rag/rag-information-retrieval

## 6. Generation defaults

Initial tutoring defaults (to be evaluated, not treated as permanent truth):
- temperature: 0.5
- top_p: 0.8
- top_k: 20
- presence_penalty: 0.2
- repetition_penalty: 1.05
- max_new_tokens: 1024
- context budget: keep retrieved source text concise and within the model server's configured context window.

The Qwen model card gives general instruct-mode sampling guidance of temperature 0.7, top_p 0.8, top_k 20, presence_penalty 1.5, repetition_penalty 1.0. EVIL AI starts with a lower presence penalty to test Hindi/Hinglish stability; evaluate this against a fixed test set and tune based on evidence:
https://huggingface.co/Qwen/Qwen3.5-4B

## 7. Answer contract

- Explain at the student's requested level.
- Use simple steps, a concrete example, and a small recap when useful.
- Use citations for web claims and document title/page references for PDF claims.
- Clearly distinguish retrieved facts from the model's own explanation.
- If sources are insufficient, say what is missing; do not fabricate citations.
- If sources disagree, disclose the disagreement.
- Offer a diagram or mini-quiz when it helps; do not force one into every answer.
- Keep responses age-appropriate and protect student privacy.

## 8. Deployment shape

- StudyShelf stays a static Cloudflare Pages frontend.
- A server-side API endpoint (Pages Function or separate FastAPI service) handles chat requests and orchestration.
- Vectorize stores document chunk embeddings and metadata.
- The trained Qwen model is served behind a private OpenAI-compatible inference endpoint (or another supported private inference API). The browser never receives the model host's secret key.
- Search credentials and model credentials live only in server-side secrets.
- Conversation history starts session-scoped and minimal. Do not collect names, school IDs, phone numbers, or other unnecessary personal data.

A free tier is useful for the prototype, but it does not mean unlimited model inference. Cloudflare Vectorize's published Workers Free quotas currently list 30 million queried vector dimensions/month and 5 million stored vector dimensions; monitor these limits:
https://developers.cloudflare.com/vectorize/platform/pricing/

## 9. MVP milestones

1. Build and test the document ingestion + page map.
2. Build PDF exact-page retrieval and RAG retrieval.
3. Add web-search adapter and citations.
4. Connect the trained Qwen adapter to inference.
5. Build the StudyShelf chat panel and page context handoff.
6. Test with a fixed set of student questions and fix failures before public release.

## Important implementation boundary

This architecture document is not a deployed RAG backend. Before deployment, the actual Cloudflare bindings/vector index, server-side secrets, search provider, and model-serving endpoint must be configured and tested.
