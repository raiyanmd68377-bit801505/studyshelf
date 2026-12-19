import { accountsReady, getSessionUser, sameOrigin } from "../_lib/auth.js";
import {
  cleanText,
  generateAgentTeam,
  json,
  loadSavedAgentMemory,
  stableId,
  lexicalScore,
  retrieveDocuments,
  safeHttpUrl,
  searchWeb
} from "../_lib/core.js";


const SCIENCE_CHAPTER_RANGES = Object.freeze({
  "cell": { start: 1, end: 6 },
  "tissues": { start: 7, end: 11 },
  "motion": { start: 12, end: 17 },
  "mixtures": { start: 18, end: 21 },
  "forces": { start: 22, end: 25 },
  "work-energy": { start: 26, end: 29 },
  "atom": { start: 30, end: 33 },
  "reproduction": { start: 34, end: 40 },
  "atomic-foundations": { start: 41, end: 44 }
});

const rateLimitBuckets = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 8;

function isWithinRateLimit(request) {
  const address = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Date.now();
  let bucket = rateLimitBuckets.get(address);
  if (!bucket || now - bucket.startedAt >= RATE_LIMIT_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateLimitBuckets.set(address, bucket);
  }
  if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) return false;
  bucket.count += 1;

  if (rateLimitBuckets.size > 1000) {
    for (const [ip, value] of rateLimitBuckets) {
      if (now - value.startedAt >= RATE_LIMIT_WINDOW_MS) rateLimitBuckets.delete(ip);
    }
  }
  return true;
}

function wantsWebSearch(message, explicit) {
  if (explicit === true) return true;
  return /\b(search|web|internet|latest|today|current|recent|news|research online)\b|\b(aaj|abhi|latest|recent)\b/i.test(message);
}

function pageNumberFromMessage(message) {
  const patterns = [
    /\b(?:pdf\s+)?page(?:\s+(?:number|no\.?))?\s*[:#-]?\s*(\d{1,3})\b/i,
    /\bpage\s*[:#-]?\s*(\d{1,3})\b/i,
    /पेज\s*(\d{1,3})/
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) {
      const page = Number(match[1]);
      if (Number.isInteger(page) && page >= 1 && page <= 1000) return page;
    }
  }
  return null;
}

function validHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-8)
    .filter((item) =>
      item &&
      ["user", "assistant"].includes(item.role) &&
      typeof item.content === "string"
    )
    .map((item) => ({
      role: item.role,
      content: cleanText(item.content, 3000)
    }))
    .filter((item) => item.content);
}

export async function onRequestPost({ request, env }) {
  if (!accountsReady(env)) {
    return json({ error: "AUTH_SETUP_REQUIRED", message: "EVIL AI accounts are not enabled yet." }, 503);
  }
  if (!sameOrigin(request)) return json({ error: "INVALID_ORIGIN" }, 403);
  const account = await getSessionUser(request, env);
  if (!account) {
    return json({ error: "AUTH_REQUIRED", message: "Sign in to use EVIL AI." }, 401);
  }
  if (!isWithinRateLimit(request)) {
    return json({ error: "RATE_LIMITED", message: "Too many requests from this connection. Please wait one minute and try again." }, 429);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 65000) {
    return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const message = cleanText(body.message, 1200);
  const requestedTeam = cleanText(body.teamType || "study", 20);
  const teamType = ["study", "research", "builder"].includes(requestedTeam) ? requestedTeam : "study";
  const chatId = cleanText(body.chatId || "", 80);
  const regenerate = body.regenerate === true;
  if (!chatId) return json({ error: "CHAT_REQUIRED", message: "Open a saved chat before sending a message." }, 400);
  const ownedChat = await env.EVIL_DB.prepare(
    "SELECT id, title FROM chats WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(chatId, account.id).first();
  if (!ownedChat) return json({ error: "CHAT_NOT_FOUND", message: "That chat does not belong to this account." }, 404);
  if (message.length < 2) {
    return json({ error: "MESSAGE_REQUIRED", message: "Type a question first." }, 400);
  }

  const documentId = cleanText(body.documentId || "", 80);
  const chapterId = cleanText(body.chapterId || "", 40);
  const chapterRange = documentId === "studyshelf-science-scan-v1"
    ? SCIENCE_CHAPTER_RANGES[chapterId] || null
    : null;
  if (chapterId && documentId === "studyshelf-science-scan-v1" && !chapterRange) {
    return json({ error: "INVALID_CHAPTER", message: "That Science chapter is not available." }, 400);
  }

  const suppliedPage = body.pdfPage === undefined || body.pdfPage === null || body.pdfPage === ""
    ? null
    : Number(body.pdfPage);
  const requestedPage = suppliedPage === null ? pageNumberFromMessage(message) : suppliedPage;

  if (requestedPage !== null && (!Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > 1000)) {
    return json({ error: "INVALID_PAGE", message: "PDF page must be between 1 and 1000." }, 400);
  }
  if (chapterRange && requestedPage !== null && requestedPage > (chapterRange.end - chapterRange.start + 1)) {
    const chapterPageCount = chapterRange.end - chapterRange.start + 1;
    return json({
      error: "PAGE_OUTSIDE_CHAPTER",
      message: "This standalone chapter PDF only has pages 1–" + chapterPageCount + ". Choose a page inside this chapter."
    }, 400);
  }

  // The website uses chapter-local pages. Map them back to the original
  // combined scan's absolute page numbers for existing Vectorize metadata.
  const pdfPage = chapterRange && requestedPage !== null
    ? chapterRange.start + requestedPage - 1
    : requestedPage;

  const sources = [];
  const contextParts = [];
  const warnings = [];
  const uploadedDocument = body.uploadedDocument && typeof body.uploadedDocument === "object"
    ? body.uploadedDocument
    : null;
  let uploadedPages = [];
  if (uploadedDocument && Array.isArray(uploadedDocument.pages)) {
    const title = cleanText(uploadedDocument.title || "Uploaded PDF", 160) || "Uploaded PDF";
    const validPages = [];
    let totalChars = 0;
    for (const page of uploadedDocument.pages.slice(0, 12)) {
      const pageNumber = Number(page.pdfPage);
      const text = cleanText(page.text, 4500);
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || !text) continue;
      if (totalChars + text.length > 20000) break;
      totalChars += text.length;
      validPages.push({ pdfPage: pageNumber, text });
    }

    if (Number.isInteger(pdfPage)) {
      const exact = validPages.find((page) => page.pdfPage === pdfPage);
      if (exact) uploadedPages = [exact];
      else warnings.push("That page was not available in the uploaded PDF text. Check the page number or upload the document again.");
    } else if (validPages.length) {
      const ranked = validPages
        .map((page) => ({ ...page, relevance: lexicalScore(message, page.text) }))
        .sort((a, b) => b.relevance - a.relevance || a.pdfPage - b.pdfPage);
      uploadedPages = ranked.some((page) => page.relevance > 0)
        ? ranked.filter((page) => page.relevance > 0).slice(0, 4)
        : ranked.slice(0, 3);
    }

    for (const page of uploadedPages) {
      const sourceNumber = sources.length + 1;
      contextParts.push(
        "[SOURCE " + sourceNumber + " | UPLOADED PDF: " + title + ", PDF page " + page.pdfPage + "]\n" +
        page.text
      );
      sources.push({
        type: "pdf_upload",
        title,
        page: page.pdfPage,
        url: ""
      });
    }
    if (!validPages.length) warnings.push("No selectable text was extracted from this PDF. Scanned pages need OCR.");
  }

  if (env.AI && env.VECTORIZE && !uploadedPages.length) {
    try {
      const retrieved = await retrieveDocuments(env, message, {
        documentId: documentId || undefined,
        pdfPage: Number.isInteger(pdfPage) ? pdfPage : undefined,
        pdfRange: chapterRange || undefined
      });

      if (retrieved.warning) warnings.push(retrieved.warning);
      for (const match of retrieved.matches) {
        const meta = match.metadata || {};
        const pageLabel = meta.pdf_page ? "PDF page " + meta.pdf_page : "PDF source";
        const sourceNumber = sources.length + 1;
        const sourceTitle = cleanText(meta.document_title || "StudyShelf PDF", 200);
        contextParts.push(
          "[SOURCE " + sourceNumber + " | PDF: " + sourceTitle + ", " + pageLabel + "]\n" +
          cleanText(meta.text, 2200)
        );
        sources.push({
          type: "pdf",
          title: sourceTitle,
          page: Number(meta.pdf_page || 0) || null,
          printedPage: Number(meta.printed_page || 0) || null,
          url: safeHttpUrl(meta.source_url || "")
        });
      }
    } catch {
      warnings.push("PDF retrieval could not be completed for this question.");
    }
  } else if (!uploadedPages.length) {
    warnings.push("PDF retrieval is not configured yet.");
  }

  let webResults = [];
  if (wantsWebSearch(message, body.useWebSearch)) {
    try {
      const web = await searchWeb(env, message);
      webResults = web.results;
      if (web.warning) warnings.push(web.warning);

      webResults.forEach((source) => {
        const sourceNumber = sources.length + 1;
        contextParts.push(
          "[SOURCE " + sourceNumber + " | WEB: " + source.title + "]\n" +
          source.description + "\nURL: " + source.url
        );
        sources.push({
          type: "web",
          title: source.title,
          url: source.url,
          description: source.description,
          age: source.age
        });
      });
    } catch {
      warnings.push("Web search did not respond. Try again later.");
    }
  }

  const savedHistory = await env.EVIL_DB.prepare(
    "SELECT id, role, content FROM messages WHERE chat_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 8"
  ).bind(chatId, account.id).all();
  const historyRows = (savedHistory.results || []).reverse();
  let replacedAssistantId = null;
  if (regenerate && historyRows.length && historyRows[historyRows.length - 1].role === "assistant") {
    replacedAssistantId = historyRows.pop().id;
  }
  const history = validHistory(historyRows);
  const messages = regenerate
    ? history
    : [...history, { role: "user", content: message }];
  const context = contextParts.length
    ? contextParts.join("\n\n---\n\n")
    : "No PDF or web sources were retrieved for this request. Do not invent source citations.";

  let generated;
  try {
    const savedMemories = await loadSavedAgentMemory(env, account.id);
    generated = await generateAgentTeam(env, messages, context, {
      isProjectOwner: String(account.email || "").trim().toLowerCase() === "raiyanmd68377@gmail.com",
      teamType,
      savedMemory: savedMemories.map((item) => "- " + item.content).join("\n"),
      enableSearchTool: (teamType === "research" || wantsWebSearch(message, body.useWebSearch)) && webResults.length === 0,
      sourceOffset: sources.length,
      maxSearchResults: Math.max(0, 8 - sources.length),
      teamId: await stableId("studyshelf-agent-team-v2:" + account.id + ":" + teamType)
    });
  } catch {
    return json({
      error: "MODEL_SERVER_UNAVAILABLE",
      message: "The EVIL AI model server is temporarily unavailable.",
      sources,
      warnings
    }, 502);
  }

  if (generated.error) {
    return json({
      error: generated.error,
      message: generated.message,
      sources,
      warnings
    }, 503);
  }

  if (Array.isArray(generated.toolSources) && generated.toolSources.length) {
    sources.push(...generated.toolSources.slice(0, Math.max(0, 8 - sources.length)));
  }

  const now = Math.floor(Date.now() / 1000);
  const statements = [];
  if (replacedAssistantId) {
    statements.push(env.EVIL_DB.prepare(
      "DELETE FROM messages WHERE id = ? AND chat_id = ? AND user_id = ? AND role = 'assistant'"
    ).bind(replacedAssistantId, chatId, account.id));
  }
  if (!regenerate) {
    statements.push(env.EVIL_DB.prepare(
      "INSERT INTO messages (id, chat_id, user_id, role, content, sources_json, created_at) "
      + "VALUES (?, ?, ?, 'user', ?, '[]', ?)"
    ).bind(crypto.randomUUID(), chatId, account.id, message, now));
    if (ownedChat.title === "New chat") {
      const nextTitle = message.replace(/\s+/g, " ").slice(0, 48) || "New chat";
      statements.push(env.EVIL_DB.prepare(
        "UPDATE chats SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?"
      ).bind(nextTitle, now, chatId, account.id));
    }
  }
  statements.push(env.EVIL_DB.prepare(
    "INSERT INTO messages (id, chat_id, user_id, role, content, sources_json, created_at) "
    + "VALUES (?, ?, ?, 'assistant', ?, ?, ?)"
  ).bind(crypto.randomUUID(), chatId, account.id, generated.answer, JSON.stringify(sources.slice(0, 8)), now));
  statements.push(env.EVIL_DB.prepare(
    "UPDATE chats SET updated_at = ? WHERE id = ? AND user_id = ?"
  ).bind(now, chatId, account.id));
  await env.EVIL_DB.batch(statements);

  return json({
    chatId,
    answer: generated.answer,
    sources,
    warnings,
    team: generated.team || null,
    mode: {
      pdf: sources.some((source) => source.type === "pdf" || source.type === "pdf_upload"),
      web: webResults.length > 0 || (generated.toolSources || []).length > 0
    }
  });
}
