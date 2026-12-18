import { chunkText, cleanText, embedTexts, json, stableId } from "../_lib/core.js";

export async function onRequestPost({ request, env }) {
  if (!env.INGEST_SECRET) {
    return json({ error: "INGEST_NOT_CONFIGURED", message: "The ingestion secret has not been configured." }, 503);
  }

  const auth = request.headers.get("authorization") || "";
  if (auth !== "Bearer " + env.INGEST_SECRET) {
    return json({ error: "UNAUTHORIZED" }, 401);
  }

  if (!env.AI || !env.VECTORIZE) {
    return json({ error: "RAG_NOT_CONFIGURED", message: "Workers AI and Vectorize bindings are required." }, 503);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 900000) {
    return json({ error: "PAYLOAD_TOO_LARGE", message: "Send a smaller page batch." }, 413);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const documentId = cleanText(body.documentId, 80);
  const title = cleanText(body.title, 200);
  const subject = cleanText(body.subject || "", 80);
  const chapter = cleanText(body.chapter || "", 160);
  const sourceUrl = cleanText(body.sourceUrl || "", 1200);
  const pages = body.pages;

  if (!documentId || !title || !Array.isArray(pages) || pages.length < 1 || pages.length > 40) {
    return json({
      error: "INVALID_DOCUMENT",
      message: "Provide documentId, title, and between 1 and 40 pages."
    }, 400);
  }

  const records = [];
  for (const page of pages) {
    const pdfPage = Number(page.pdfPage);
    const text = cleanText(page.text, 24000);
    const printedPage = (page.printedPage === null || page.printedPage === undefined || page.printedPage === "" || !Number.isInteger(Number(page.printedPage))) ? null : Number(page.printedPage);

    if (!Number.isInteger(pdfPage) || pdfPage < 1 || !text) continue;

    const chunks = chunkText(text);
    chunks.forEach((chunk, chunkIndex) => {
      records.push({
        idSeed: [documentId, pdfPage, chunkIndex].join(":"),
        text: chunk,
        metadata: {
          document_id: documentId,
          document_title: title,
          subject,
          chapter,
          pdf_page: pdfPage,
          printed_page: printedPage,
          chunk_index: chunkIndex,
          content_type: "pdf",
          source_url: sourceUrl,
          text: chunk
        }
      });
    });
  }

  if (!records.length) {
    return json({ error: "NO_READABLE_TEXT", message: "No readable page text was supplied." }, 422);
  }

  let inserted = 0;
  for (let offset = 0; offset < records.length; offset += 8) {
    const batch = records.slice(offset, offset + 8);
    const vectors = await embedTexts(env, batch.map((record) => record.text));

    const vectorRows = await Promise.all(batch.map(async (record, index) => ({
      id: await stableId(record.idSeed),
      values: vectors[index],
      metadata: record.metadata
    })));

    const indexDetails = await env.VECTORIZE.describe();
    const expectedDimensions = Number(indexDetails?.dimensions || 1024);
    if (vectorRows.some((row) => row.values.length !== expectedDimensions)) {
      return json({
        error: "EMBEDDING_DIMENSION_MISMATCH",
        message: "The embedding model output does not match the configured 1024-dimensional Vectorize index."
      }, 500);
    }

    await env.VECTORIZE.upsert(vectorRows);
    inserted += vectorRows.length;
  }

  return json({
    status: "accepted",
    documentId,
    chunksUpserted: inserted,
    pagesReceived: pages.length,
    note: "Vectorize upserts are asynchronous; new chunks may take a short time to become searchable."
  }, 202);
}
