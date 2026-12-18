(() => {
  "use strict";

  const root = document.documentElement;
  const THEME_KEY = "studyshelf-evil-ai-theme";
  const WEB_SEARCH_KEY = "studyshelf-evil-ai-websearch";
  const chats = [];
  let activeChatId = null;
  let pending = false;
  let requestController = null;
  let toastTimer = null;

  const $ = (selector) => document.querySelector(selector);
  const welcome = $("#welcome-screen");
  const conversation = $("#conversation");
  const promptInput = $("#prompt-input");
  const sendButton = $("#send-button");
  const sendLabel = $("#send-label");
  const chatList = $("#chat-list");
  const toast = $("#toast");
  const sourceContext = $("#source-context");
  const webSearch = $("#web-search");
  const connectionPill = $("#connection-pill");
  const connectionText = $("#connection-text");

  function applyTheme(theme) {
    root.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    const isDark = theme === "dark";
    $("#theme-icon").textContent = isDark ? "☼" : "☾";
    $("#theme-label").textContent = isDark ? "Light mode" : "Dark mode";
    $("#theme-toggle").setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    const themeColor = isDark ? "#10131b" : "#f6f7fb";
    document.querySelector('meta[name="theme-color"]').setAttribute("content", themeColor);
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const preferred = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    applyTheme(saved || preferred);
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
  }

  function makeId() {
    return "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function activeChat() {
    return chats.find((chat) => chat.id === activeChatId);
  }

  function createChat() {
    const chat = { id: makeId(), title: "New chat", messages: [] };
    chats.unshift(chat);
    activeChatId = chat.id;
    renderChatList();
    renderConversation();
    promptInput.focus();
    closeMobileSidebar();
  }

  function renderChatList() {
    chatList.replaceChildren();
    if (!chats.length) {
      const empty = document.createElement("div");
      empty.className = "chat-list-empty";
      empty.textContent = "Your recent chats will appear here.";
      chatList.appendChild(empty);
      return;
    }

    chats.slice(0, 30).forEach((chat) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chat-item" + (chat.id === activeChatId ? " active" : "");
      button.setAttribute("aria-current", chat.id === activeChatId ? "page" : "false");
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M20 11.5a7.5 7.5 0 0 1-8 7.5 8.8 8.8 0 0 1-3.6-.8L4 20l1.2-3.7A7.2 7.2 0 0 1 4 12.5 7.5 7.5 0 0 1 12 5a7.5 7.5 0 0 1 8 6.5Z");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.6");
      icon.appendChild(path);
      const label = document.createElement("span");
      label.textContent = chat.title;
      button.append(icon, label);
      button.addEventListener("click", () => {
        activeChatId = chat.id;
        renderChatList();
        renderConversation();
        closeMobileSidebar();
      });
      chatList.appendChild(button);
    });
  }

  function appendSources(container, sources) {
    const safeSources = Array.isArray(sources) ? sources.filter((source) => source && source.title) : [];
    if (!safeSources.length) return;

    const section = document.createElement("div");
    section.className = "message-sources";
    const heading = document.createElement("div");
    heading.className = "message-sources-title";
    heading.textContent = "SOURCES & REFERENCES";
    section.appendChild(heading);

    safeSources.forEach((source, index) => {
      const link = document.createElement("a");
      link.className = "source-link";
      link.rel = "noopener noreferrer";
      const page = source.page ? " · PDF page " + source.page : "";
      link.textContent = "[" + (index + 1) + "] " + source.title + page;
      if (source.url && /^https?:\/\//i.test(source.url)) {
        link.href = source.url;
        link.target = "_blank";
      } else {
        link.href = "#";
        link.addEventListener("click", (event) => event.preventDefault());
      }
      section.appendChild(link);
    });
    container.appendChild(section);
  }

  function appendMessage(message, index) {
    const row = document.createElement("article");
    row.className = "message-row " + (message.role === "user" ? "message-user" : "message-assistant");

    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = message.role === "user" ? "Y" : "✦";

    const content = document.createElement("div");
    content.className = "message-content";

    const name = document.createElement("div");
    name.className = "message-name";
    name.textContent = message.role === "user" ? "YOU" : "EVIL AI";

    const text = document.createElement("div");
    text.className = "message-text";
    text.textContent = message.content;

    content.append(name, text);
    if (message.role === "assistant" && message.sources) appendSources(content, message.sources);

    if (message.role === "assistant" && message.content) {
      const actions = document.createElement("div");
      actions.className = "message-actions";
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "message-action";
      copy.textContent = "Copy answer";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(message.content);
          showToast("Answer copied.");
        } catch {
          showToast("Copy is not available in this browser.");
        }
      });
      actions.appendChild(copy);
      content.appendChild(actions);
    }

    row.append(avatar, content);
    conversation.appendChild(row);
  }

  function renderConversation() {
    const chat = activeChat();
    if (!chat || !chat.messages.length) {
      welcome.hidden = false;
      conversation.hidden = true;
      conversation.replaceChildren();
      return;
    }
    welcome.hidden = true;
    conversation.hidden = false;
    conversation.replaceChildren();
    chat.messages.forEach((message, index) => appendMessage(message, index));
    conversation.scrollTop = conversation.scrollHeight;
  }

  function addMessage(role, content, sources = []) {
    const chat = activeChat();
    if (!chat) return;
    const message = { role, content, sources };
    chat.messages.push(message);
    if (role === "user" && chat.title === "New chat") {
      chat.title = content.replace(/\s+/g, " ").slice(0, 34) || "New chat";
      renderChatList();
    }
    renderConversation();
    return message;
  }

  function setPending(value) {
    pending = value;
    sendButton.disabled = value || !promptInput.value.trim();
    promptInput.disabled = value;
    sendLabel.textContent = value ? "Thinking…" : "Send";
    sendButton.setAttribute("aria-label", value ? "Waiting for response" : "Send message");
    $("#new-chat").disabled = value;
    chatList.querySelectorAll("button").forEach((button) => { button.disabled = value; });
  }

  function addThinking() {
    const row = document.createElement("div");
    row.className = "thinking-row";
    row.id = "thinking-indicator";
    const avatar = document.createElement("div");
    avatar.className = "message-avatar";
    avatar.textContent = "✦";
    const text = document.createElement("div");
    text.className = "message-content";
    const name = document.createElement("div");
    name.className = "message-name";
    name.textContent = "EVIL AI IS THINKING";
    const dots = document.createElement("div");
    dots.className = "thinking-dots";
    for (let i = 0; i < 3; i++) {
      const dot = document.createElement("span");
      dots.appendChild(dot);
    }
    text.append(name, dots);
    row.append(avatar, text);
    conversation.appendChild(row);
    conversation.scrollTop = conversation.scrollHeight;
  }

  function removeThinking() {
    $("#thinking-indicator")?.remove();
  }

  async function sendMessage(text) {
    const message = text.trim();
    if (!message || pending) return;
    if (!activeChat()) createChat();

    const chat = activeChat();
    const history = chat.messages.slice(-8).map((item) => ({
      role: item.role,
      content: item.content
    }));

    addMessage("user", message);
    promptInput.value = "";
    resizeInput();
    setPending(true);
    addThinking();

    requestController = new AbortController();
    const timeout = setTimeout(() => requestController?.abort(), 45000);

    try {
      const selectedDocument = sourceContext.value;
      const contextHint = selectedDocument ? "Class 9 Science PDF selected" : "No PDF selected";
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        signal: requestController.signal,
        body: JSON.stringify({
          message,
          documentId: selectedDocument,
          pdfPage: null,
          useWebSearch: webSearch.checked,
          history
        })
      });

      const result = await response.json().catch(() => ({}));
      removeThinking();

      if (!response.ok) {
        const detail = result.message || (response.status === 503
          ? "EVIL AI is not connected yet. The model and retrieval services still need setup."
          : "The request could not be completed. Please try again.");
        addMessage("assistant", detail, result.sources || []);
        if (result.warnings?.length) showToast(result.warnings.join(" "));
      } else {
        addMessage("assistant", result.answer || "I could not create an answer for that request.", result.sources || []);
        if (result.warnings?.length) showToast(result.warnings.join(" "));
      }
    } catch (error) {
      removeThinking();
      const detail = error.name === "AbortError"
        ? "This request took too long or was cancelled. Please try again."
        : "Connection issue. Check your internet and try again.";
      addMessage("assistant", detail);
    } finally {
      clearTimeout(timeout);
      requestController = null;
      setPending(false);
      promptInput.focus();
    }
  }

  function resizeInput() {
    promptInput.style.height = "auto";
    promptInput.style.height = Math.min(promptInput.scrollHeight, 160) + "px";
    sendButton.disabled = pending || !promptInput.value.trim();
  }

  async function refreshStatus() {
    const button = $("#refresh-status");
    button.disabled = true;
    button.innerHTML = "Checking…";
    try {
      const response = await fetch("/api/health", { headers: { "Accept": "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error("Health endpoint unavailable");
      const result = await response.json();
      const config = result.configured || {};
      const setRow = (key, ready, label) => {
        $("#status-" + key).classList.toggle("ready", Boolean(ready));
        $("#status-" + key + "-text").textContent = label || (ready ? "Ready" : "Pending");
      };

      const modelReady = Boolean(config.modelReady || config.modelEndpoint || config.workersAI);
      const pdfReady = Boolean(config.pdfReady || (config.workersAI && config.vectorize));
      setRow("frontend", true, "Ready");
      setRow("retrieval", pdfReady, pdfReady ? "Index linked" : "Needs index");
      setRow("model", modelReady, modelReady ? (config.modelEndpoint ? "Custom model" : "Gemma 4") : "Needs AI binding");
      setRow("web", config.webSearch, config.webSearchApi ? "Gateway needed" : (config.webSearch ? "Ready" : "Not connected"));

      connectionPill.classList.toggle("is-ready", modelReady);
      connectionText.textContent = modelReady ? "Model configured" : "Setup in progress";
      $("#status-pulse").style.background = modelReady ? "var(--good)" : "var(--warning)";
      $("#rail-status-title").textContent = modelReady ? "Hosted model configured" : "AI model connection needed";

      if (modelReady) {
        const modelName = config.generationModel || "the configured model";
        $("#rail-status-copy").textContent =
          "Chat runs on " + modelName + ". " +
          (pdfReady ? "Vectorize is linked; Science pages still need indexing." : "PDF answers need the Vectorize index.") + " " +
          (config.webSearchApi
            ? "Live web research needs AI Gateway credits or a search-provider key."
            : "Live web research still needs its search connection.");
        $("#disclaimer").textContent =
          "AI can make mistakes. Check sources. PDF answers require an indexed document.";
      } else {
        $("#rail-status-copy").textContent =
          "The interface is ready, but the Cloudflare Workers AI binding named AI must be connected before chat can answer.";
        $("#disclaimer").textContent =
          "EVIL AI is waiting for its AI service connection. No answers are generated until the model is available.";
      }
    } catch {
      connectionPill.classList.remove("is-ready");
      connectionText.textContent = "Backend not reachable";
      $("#rail-status-title").textContent = "Backend not reachable";
      $("#rail-status-copy").textContent = "The chat interface loaded, but the health endpoint could not be reached.";
      setRowFallback();
    } finally {
      button.disabled = false;
      button.innerHTML = 'Refresh status <span>↻</span>';
    }
  }

  function setRowFallback() {
    ["retrieval", "model", "web"].forEach((key) => {
      $("#status-" + key).classList.remove("ready");
      $("#status-" + key + "-text").textContent = "Unavailable";
    });
  }

  function openMobileSidebar() {
    $("#sidebar").classList.add("open");
    $("#mobile-scrim").classList.add("show");
  }
  function closeMobileSidebar() {
    $("#sidebar").classList.remove("open");
    $("#mobile-scrim").classList.remove("show");
  }

  $("#theme-toggle").addEventListener("click", () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });
  $("#new-chat").addEventListener("click", createChat);
  $("#refresh-status").addEventListener("click", refreshStatus);
  $("#sidebar-open").addEventListener("click", openMobileSidebar);
  $("#sidebar-close").addEventListener("click", closeMobileSidebar);
  $("#mobile-scrim").addEventListener("click", closeMobileSidebar);

  $("#chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage(promptInput.value);
  });
  promptInput.addEventListener("input", resizeInput);
  promptInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage(promptInput.value);
    }
  });

  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!activeChat()) createChat();
      if (button.dataset.document) sourceContext.value = button.dataset.document;
      $("#context-hint").textContent = sourceContext.value
        ? "Class 9 Science PDF selected."
        : "PDF page questions work after the document is indexed.";
      promptInput.value = button.dataset.prompt || "";
      resizeInput();
      promptInput.focus();
    });
  });

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      createChat();
    }
    if (event.key === "Escape") closeMobileSidebar();
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) {
      event.preventDefault();
      promptInput.focus();
    }
  });

  initTheme();
  try { webSearch.checked = localStorage.getItem(WEB_SEARCH_KEY) === "on"; } catch {}
  webSearch.addEventListener("change", () => {
    try { localStorage.setItem(WEB_SEARCH_KEY, webSearch.checked ? "on" : "off"); } catch {}
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get("document") === "science") {
    sourceContext.value = "studyshelf-science-scan-v1";
    $("#context-hint").textContent = "Class 9 Science PDF selected.";
  }
  sourceContext.addEventListener("change", () => {
    $("#context-hint").textContent = sourceContext.value
      ? "Class 9 Science PDF selected."
      : "PDF page questions work after the document is indexed.";
  });

  createChat();
  refreshStatus();
})();