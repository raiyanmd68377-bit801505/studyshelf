(() => {
  "use strict";

  const root = document.documentElement;
  const THEME_KEY = "studyshelf-evil-ai-theme";
  const WEB_SEARCH_KEY = "studyshelf-evil-ai-websearch";
  const PINNED_KEY = "studyshelf-evil-ai-pinned-chats";
  let speakingMessageId = null;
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
  const chatSearch = $("#chat-search");
  const pdfFileInput = $("#pdf-file");
  const pdfStatus = $("#pdf-status");
  const pdfClear = $("#pdf-clear");
  const voiceButton = $("#voice-input");
  const voiceStatus = $("#voice-status");
  const PDFJS_VERSION = "6.5.438";
  const PDFJS_MODULE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VERSION + "/build/pdf.mjs";
  const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VERSION + "/build/pdf.worker.mjs";
  let speechRecognition = null;
  let uploadedPdf = null;
  const toast = $("#toast");
  const sourceContext = $("#source-context");
  const webSearch = $("#web-search");
  const connectionPill = $("#connection-pill");
  const connectionText = $("#connection-text");
  const TEAM_PREF_KEY = "studyshelf-evil-ai-team";
  const TEAM_PROFILES = {
    study: { name: "Study Team", description: "Learning, tutoring, practice and revision" },
    research: { name: "Research Team", description: "Evidence, source analysis and deeper research" },
    builder: { name: "Builder Team", description: "Project plans, code drafts and workflows" }
  };
  let activeTeamType = "study";
  try {
    const savedTeam = localStorage.getItem(TEAM_PREF_KEY);
    if (Object.prototype.hasOwnProperty.call(TEAM_PROFILES, savedTeam)) activeTeamType = savedTeam;
  } catch {}

  function applyAgentTeamType(teamType) {
    if (!Object.prototype.hasOwnProperty.call(TEAM_PROFILES, teamType)) return;
    activeTeamType = teamType;
    try { localStorage.setItem(TEAM_PREF_KEY, teamType); } catch {}
    const profile = TEAM_PROFILES[teamType];
    $("#agent-team-title").textContent = profile.name;
    $("#agent-team-description").textContent = profile.description;
    document.querySelectorAll("[data-team-type]").forEach((button) => {
      const selected = button.dataset.teamType === teamType;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    setAgentTeamState(null, "ready");
  }

  function renderAgentModelBenchmarks(team) {
    const holder = $("#agent-model-benchmarks");
    if (!holder) return;
    holder.replaceChildren();
    const rows = Array.isArray(team?.optimization?.modelBenchmarks) ? team.optimization.modelBenchmarks : [];
    if (!rows.length) {
      const empty = document.createElement("span");
      empty.className = "agent-memory-empty";
      empty.textContent = "Per-agent model timings appear after a successful run.";
      holder.appendChild(empty);
      return;
    }
    rows.forEach((metric) => {
      const card = document.createElement("div");
      card.className = "agent-model-metric";
      const role = document.createElement("strong");
      role.textContent = String(metric.agentRole || "agent");
      const latency = document.createElement("span");
      latency.textContent = metric.success ? (Number(metric.lastLatencyMs || 0) / 1000).toFixed(2) + " s" : "Failed";
      const model = document.createElement("small");
      const shortModel = String(metric.model || "model unavailable").split("/").pop();
      const averageMs = Math.max(0, Number(metric.averageLatencyMs || metric.lastLatencyMs || 0));
      const samples = Math.max(1, Number(metric.sampleRuns || 1));
      model.textContent = shortModel + " · avg " + averageMs.toFixed(0) + "ms · n=" + samples;
      model.title = String(metric.model || "") + " | last " + Number(metric.lastLatencyMs || 0) + "ms | rolling avg " + averageMs.toFixed(0) + "ms across " + samples + " runs";
      card.append(role, latency, model);
      holder.appendChild(card);
    });
  }

  async function loadPrivateMemory() {
    const holder = $("#agent-memory-list");
    const count = $("#agent-memory-count");
    if (!holder || !count) return;
    holder.replaceChildren();
    const loading = document.createElement("span");
    loading.className = "agent-memory-empty";
    loading.textContent = "Loading private memory…";
    holder.appendChild(loading);
    try {
      const response = await fetch("/api/memory", {
        credentials: "same-origin",
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Memory could not be loaded.");
      const memories = Array.isArray(data.memories) ? data.memories : [];
      count.textContent = memories.length + " / 12 saved";
      holder.replaceChildren();
      if (!memories.length) {
        const empty = document.createElement("span");
        empty.className = "agent-memory-empty";
        empty.textContent = "No saved notes yet. Add a preference or project detail above.";
        holder.appendChild(empty);
        return;
      }
      memories.forEach((memory) => {
        const row = document.createElement("div");
        row.className = "agent-memory-row";
        const text = document.createElement("span");
        text.textContent = memory.content;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Delete";
        remove.setAttribute("aria-label", "Delete saved memory");
        remove.addEventListener("click", () => deletePrivateMemory(memory.id));
        row.append(text, remove);
        holder.appendChild(row);
      });
    } catch (error) {
      holder.replaceChildren();
      const failed = document.createElement("span");
      failed.className = "agent-memory-empty";
      failed.textContent = error.message || "Private memory could not be loaded.";
      holder.appendChild(failed);
    }
  }

  async function savePrivateMemory() {
    const input = $("#agent-memory-input");
    const button = $("#agent-memory-save");
    const content = String(input.value || "").trim();
    if (!content) {
      showToast("Write a short project note or preference first.");
      return;
    }
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      const response = await fetch("/api/memory", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ content })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Memory could not be saved.");
      input.value = "";
      await loadPrivateMemory();
      showToast("Saved to your private EVIL AI memory.");
    } catch (error) {
      showToast(error.message || "Memory could not be saved.");
    } finally {
      button.disabled = false;
      button.textContent = "Save";
    }
  }

  async function deletePrivateMemory(id) {
    try {
      const response = await fetch("/api/memory", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ id })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.deleted) throw new Error(result.message || "Memory could not be deleted.");
      await loadPrivateMemory();
      showToast("Saved memory deleted.");
    } catch (error) {
      showToast(error.message || "Memory could not be deleted.");
    }
  }

  function setAgentTeamState(team, phase = "ready") {
    const status = $("#agent-team-status");
    const note = $("#agent-team-note");
    const cards = Array.from(document.querySelectorAll("[data-agent-id]"));
    const labels = {
      commander: "Commander",
      research: "Research",
      builder: "Builder",
      critic: "Critic",
      memory: "Memory"
    };
    const fallbackStates = {
      commander: phase === "working" ? "Planning" : "Ready",
      research: phase === "working" ? "Running" : "Ready",
      builder: phase === "working" ? "Running" : "Ready",
      critic: phase === "working" ? "Queued" : "Ready",
      memory: phase === "working" ? "Optimizing" : "Ready"
    };

    if (team && Array.isArray(team.agents)) {
      const byId = new Map(team.agents.map((agent) => [agent.id, agent]));
      cards.forEach((card) => {
        const agent = byId.get(card.dataset.agentId);
        const state = agent?.status || "unavailable";
        card.dataset.state = state === "fallback" ? "completed" : state;
        const stateLabel = state === "completed" ? "Done" : state === "fallback" ? "Fallback" : state === "unavailable" ? "Offline" : "Ready";
        const meta = card.querySelector("em");
        if (meta) meta.textContent = stateLabel;
      });
      const seconds = Math.max(0, Number(team.elapsedMs || 0)) / 1000;
      const profile = TEAM_PROFILES[team.type] || TEAM_PROFILES[activeTeamType];
      $("#agent-team-title").textContent = team.name || profile.name;
      $("#agent-team-description").textContent = profile.description;
      status.textContent = team.completed + "/5 agents · " + seconds.toFixed(1) + "s";
      renderAgentModelBenchmarks(team);
      const optimization = team.optimization || {};
      note.textContent = "Private " + profile.name + " · team " + String(team.id || "").toUpperCase()
        + " · " + (team.reviewCycles || 0) + " review cycle"
        + " · " + (optimization.historicalRuns || 0) + " prior run metrics"
        + " · prompt pack " + (team.promptVersion || "team-v2")
        + ". Bounded review and context tuning improve future runs; production code and safety rules are not silently rewritten.";
      return;
    }

    cards.forEach((card) => {
      const id = card.dataset.agentId;
      card.dataset.state = phase === "working" && ["commander", "research", "builder", "memory"].includes(id) ? "working" : "ready";
      const meta = card.querySelector("em");
      if (meta) meta.textContent = fallbackStates[id] || labels[id] || "Ready";
    });
    status.textContent = phase === "working" ? "Squad running…" : phase === "error" ? "Retry needed" : "Ready · 5 agents";
    if (phase === "working") renderAgentModelBenchmarks(null);
    note.textContent = phase === "working"
      ? "Commander is routing the request. Research and Builder run in parallel; Critic reviews their work before final synthesis."
      : phase === "error"
        ? "This run did not return team telemetry. Check the connection and try again."
        : "Your account gets its own team identity. Specialists coordinate on each request; privacy-safe performance metrics tune future context compression.";
  }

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


  function persistPinnedChats() {
    // Conversation content is stored server-side in the signed-in user's account.
  }

  async function loadChats() {
    const response = await fetch("/api/chats", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error("Could not load saved chats.");
    const data = await response.json();
    chats.splice(0, chats.length, ...(data.chats || []).map((chat) => ({
      id: chat.id,
      title: chat.title || "New chat",
      pinned: Boolean(chat.pinned),
      messages: []
    })));
    renderChatList();
    if (chats.length) await openChat(chats[0].id);
    else await createChat();
  }

  async function openChat(chatId) {
    const chat = chats.find((item) => item.id === chatId);
    if (!chat) return;
    const response = await fetch("/api/chats/" + encodeURIComponent(chatId), {
      credentials: "same-origin",
      cache: "no-store"
    });
    if (!response.ok) {
      showToast("Could not open this saved chat.");
      return;
    }
    const data = await response.json();
    chat.messages = (data.messages || []).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      sources: Array.isArray(message.sources) ? message.sources : [],
      feedback: null
    }));
    activeChatId = chat.id;
    stopSpeaking();
    renderChatList();
    renderConversation();
    updateChatToolbar();
    closeMobileSidebar();
  }

  async function togglePin(chatId) {
    const chat = chats.find((item) => item.id === chatId);
    if (!chat) return;
    const next = !chat.pinned;
    try {
      const response = await fetch("/api/chats/" + encodeURIComponent(chatId), {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ pinned: next })
      });
      if (!response.ok) throw new Error("Save failed");
      chat.pinned = next;
      renderChatList();
      updateChatToolbar();
      showToast(next ? "Chat pinned to your account." : "Chat unpinned.");
    } catch {
      showToast("Could not update the saved chat.");
    }
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    speakingMessageId = null;
    document.querySelectorAll(".message-speak").forEach((button) => {
      button.textContent = "🔊 Speak";
      button.setAttribute("aria-label", "Read answer aloud");
      button.classList.remove("active");
    });
  }

  function speakMessage(message, button) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      showToast("Speech is not supported by this browser.");
      return;
    }
    if (speakingMessageId === button.dataset.messageId) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const spokenText = String(message.content || "").replace(/https?:\/\/\S+/g, " link ").replace(/[*_#`]/g, "");
    if (!spokenText.trim()) return;
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = /[\u0900-\u097f]/.test(spokenText) ? "hi-IN" : "en-IN";
    utterance.rate = 1;
    utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find((voice) => voice.lang === utterance.lang)
      || voices.find((voice) => voice.lang.toLowerCase().startsWith(utterance.lang.slice(0, 2)));
    if (preferredVoice) utterance.voice = preferredVoice;
    speakingMessageId = button.dataset.messageId;
    button.textContent = "■ Stop";
    button.setAttribute("aria-label", "Stop reading answer");
    button.classList.add("active");
    utterance.onend = stopSpeaking;
    utterance.onerror = stopSpeaking;
    window.speechSynthesis.speak(utterance);
  }

  async function createChat() {
    try {
      const response = await fetch("/api/chats", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Accept": "application/json" }
      });
      if (!response.ok) throw new Error("Could not create chat.");
      const data = await response.json();
      const chat = { id: data.id, title: data.title || "New chat", messages: [], pinned: false };
      chats.unshift(chat);
      activeChatId = chat.id;
      renderChatList();
      renderConversation();
      updateChatToolbar();
      promptInput.focus();
      closeMobileSidebar();
    } catch {
      showToast("Sign in again to create a saved chat.");
    }
  }

  function updateChatToolbar() {
    const chat = activeChat();
    const pinned = Boolean(chat && chat.pinned);
    const canUse = Boolean(chat && chat.messages.length && !pending);
    const pinButton = $("#pin-active-chat");
    pinButton.disabled = !canUse;
    pinButton.textContent = pinned ? "📌 Pinned" : "＋ Pin chat";
    pinButton.setAttribute("aria-pressed", pinned ? "true" : "false");
    pinButton.title = pinned ? "Unpin the whole conversation" : "Pin the whole conversation";
    $("#export-chat").disabled = !canUse;
    $("#print-chat").disabled = !canUse;
  }

  function renderChatList() {
    chatList.replaceChildren();
    const query = (chatSearch.value || "").trim().toLowerCase();
    const matchesQuery = (chat) => !query
      || chat.title.toLowerCase().includes(query)
      || chat.messages.some((message) => String(message.content || "").toLowerCase().includes(query));
    const pinned = chats.filter((chat) => chat.pinned && matchesQuery(chat));
    const recent = chats.filter((chat) => !chat.pinned && matchesQuery(chat)).slice(0, 30);

    if (!pinned.length && !recent.length) {
      const empty = document.createElement("div");
      empty.className = "chat-list-empty";
      empty.textContent = query ? "No chats match that search." : "Your chats will appear here.";
      chatList.appendChild(empty);
      return;
    }

    const renderSection = (label, items) => {
      if (!items.length) return;
      const heading = document.createElement("div");
      heading.className = "chat-list-heading";
      heading.textContent = label;
      chatList.appendChild(heading);

      items.forEach((chat) => {
        const wrap = document.createElement("div");
        wrap.className = "chat-list-row";
        const open = document.createElement("button");
        open.type = "button";
        open.className = "chat-item" + (chat.id === activeChatId ? " active" : "");
        open.setAttribute("aria-current", chat.id === activeChatId ? "page" : "false");

        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M20 11.5a7.5 7.5 0 0 1-8 7.5 8.8 8.8 0 0 1-3.6-.8L4 20l1.2-3.7A7.2 7.2 0 0 1 4 12.5 7.5 7.5 0 0 1 12 5a7.5 7.5 0 0 1 8 6.5Z");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "currentColor");
        path.setAttribute("stroke-width", "1.6");
        icon.appendChild(path);
        const labelNode = document.createElement("span");
        labelNode.textContent = chat.title;
        open.append(icon, labelNode);
        open.addEventListener("click", () => openChat(chat.id));

        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "chat-pin-toggle" + (chat.pinned ? " is-pinned" : "");
        pin.textContent = chat.pinned ? "📌" : "＋";
        pin.title = chat.pinned ? "Unpin entire chat" : "Pin entire chat";
        pin.setAttribute("aria-label", pin.title);
        pin.setAttribute("aria-pressed", chat.pinned ? "true" : "false");
        pin.addEventListener("click", () => togglePin(chat.id));

        wrap.append(open, pin);
        chatList.appendChild(wrap);
      });
    };
    renderSection("PINNED CHATS", pinned);
    renderSection("RECENT CHATS", recent);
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


  function appendMessage(message, index, isLastAssistant) {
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
      copy.textContent = "Copy";
      copy.addEventListener("click", async () => {
        try {
          if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(message.content);
          } else {
            const field = document.createElement("textarea");
            field.value = message.content;
            field.style.position = "fixed";
            field.style.opacity = "0";
            document.body.appendChild(field);
            field.select();
            const copied = document.execCommand("copy");
            field.remove();
            if (!copied) throw new Error("Copy failed");
          }
          showToast("Answer copied.");
        } catch {
          showToast("Copy is not available in this browser.");
        }
      });

      const speak = document.createElement("button");
      speak.type = "button";
      speak.className = "message-action message-speak";
      speak.textContent = "🔊 Speak";
      speak.dataset.messageId = String(index);
      speak.addEventListener("click", () => speakMessage(message, speak));

      const like = document.createElement("button");
      like.type = "button";
      like.className = "message-action message-feedback" + (message.feedback === "like" ? " active" : "");
      like.textContent = "👍 Like";
      like.dataset.feedback = "like";
      like.setAttribute("aria-pressed", message.feedback === "like" ? "true" : "false");
      like.addEventListener("click", () => setMessageFeedback(message, "like", actions));

      const dislike = document.createElement("button");
      dislike.type = "button";
      dislike.className = "message-action message-feedback" + (message.feedback === "dislike" ? " active" : "");
      dislike.textContent = "👎 Dislike";
      dislike.dataset.feedback = "dislike";
      dislike.setAttribute("aria-pressed", message.feedback === "dislike" ? "true" : "false");
      dislike.addEventListener("click", () => setMessageFeedback(message, "dislike", actions));

      actions.append(copy, speak, like, dislike);
      const followups = document.createElement("div");
      followups.className = "message-followups";
      [
        ["Explain simpler", "Explain your previous answer in simpler language, keeping the important points."],
        ["Give an example", "Give a practical, everyday example for your previous answer."],
        ["Step by step", "Break your previous answer into clear numbered steps."]
      ].forEach(([label, prompt]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "message-action followup-action";
        button.textContent = label;
        button.addEventListener("click", () => sendMessage(prompt));
        followups.appendChild(button);
      });
      actions.appendChild(followups);

      if (isLastAssistant) {
        const regenerate = document.createElement("button");
        regenerate.type = "button";
        regenerate.className = "message-action";
        regenerate.textContent = "↻ Regenerate";
        regenerate.addEventListener("click", regenerateLastAnswer);
        actions.appendChild(regenerate);
      }
      content.appendChild(actions);
    }
    row.append(avatar, content);
    conversation.appendChild(row);
  }

  function setMessageFeedback(message, value, actions) {
    message.feedback = message.feedback === value ? null : value;
    actions.querySelectorAll("[data-feedback]").forEach((button) => {
      const active = button.dataset.feedback === message.feedback;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const chat = activeChat();
    if (chat && chat.pinned) persistPinnedChats();
    showToast(message.feedback === "like" ? "Thanks for the feedback." : message.feedback === "dislike" ? "Feedback noted." : "Feedback cleared.");
  }

  function renderConversation() {
    stopSpeaking();
    const chat = activeChat();
    if (!chat || !chat.messages.length) {
      welcome.hidden = false;
      conversation.hidden = true;
      conversation.replaceChildren();
      updateChatToolbar();
      return;
    }
    welcome.hidden = true;
    conversation.hidden = false;
    conversation.replaceChildren();
    chat.messages.forEach((message, index) => {
      appendMessage(message, index, message.role === "assistant" && index === chat.messages.length - 1);
    });
    conversation.scrollTop = conversation.scrollHeight;
    updateChatToolbar();
  }

  function addMessage(role, content, sources = []) {
    const chat = activeChat();
    if (!chat) return;
    const message = { role, content, sources, feedback: null };
    chat.messages.push(message);
    if (role === "user" && chat.title === "New chat") {
      chat.title = content.replace(/\s+/g, " ").slice(0, 34) || "New chat";
      renderChatList();
    }
    if (chat.pinned) persistPinnedChats();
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
    document.querySelectorAll(".message-action").forEach((button) => { button.disabled = value; });
    updateChatToolbar();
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
    name.textContent = "YOUR AGENT SQUAD IS WORKING";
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

  async function sendMessage(text, options = {}) {
    const message = String(text || "").trim();
    if (!message || pending) return;
    if (!activeChat()) await createChat();
    const chat = activeChat();
    if (!chat) return;
    const addUserMessage = options.addUserMessage !== false;
    if (addUserMessage) addMessage("user", message);
    promptInput.value = "";
    resizeInput();
    setPending(true);
    addThinking();
    setAgentTeamState(null, "working");
    requestController = new AbortController();
    const timeout = setTimeout(() => requestController?.abort(), 45000);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        signal: requestController.signal,
        body: JSON.stringify({
          message,
          documentId: uploadedPdf ? "" : sourceContext.value,
          pdfPage: null,
          uploadedDocument: selectUploadedPdfPages(message),
          useWebSearch: webSearch.checked,
          teamType: activeTeamType,
          chatId: chat.id,
          regenerate: options.regenerate === true
        })
      });
      const result = await response.json().catch(() => ({}));
      removeThinking();
      setAgentTeamState(result.team || null, response.ok ? "completed" : "error");
      if (!response.ok) {
        const detail = result.message || (response.status === 503
          ? "EVIL AI's model service is not connected yet. Check the system status."
          : "The request could not be completed. Please try again.");
        addMessage("assistant", detail, result.sources || []);
        if (result.warnings?.length) showToast(result.warnings.join(" "));
      } else {
        addMessage("assistant", result.answer || "I could not create an answer for that request.", result.sources || []);
        if (result.warnings?.length) showToast(result.warnings.join(" "));
      }
    } catch (error) {
      removeThinking();
      setAgentTeamState(null, "error");
      const detail = error.name === "AbortError"
        ? "This request took too long or was cancelled. Please try again."
        : "Connection issue. Check your internet and try again.";
      addMessage("assistant", detail);
    } finally {
      clearTimeout(timeout);
      requestController = null;
      setPending(false);
      renderConversation();
      promptInput.focus();
    }
  }

  function requestedPdfPage(message) {
    const patterns = [
      /\b(?:pdf\s+)?page(?:\s+(?:number|no\.?))?\s*[:#-]?\s*(\d{1,3})\b/i,
      /\bpage\s*[:#-]?\s*(\d{1,3})\b/i,
      /पेज\s*(\d{1,3})/i
    ];
    for (const pattern of patterns) {
      const match = message.match(pattern);
      if (match) return Number(match[1]);
    }
    return null;
  }

  function selectUploadedPdfPages(message) {
    if (!uploadedPdf || !uploadedPdf.pages.length) return null;
    const exactPage = requestedPdfPage(message);
    if (exactPage !== null) {
      const found = uploadedPdf.pages.find((page) => page.pdfPage === exactPage);
      return { title: uploadedPdf.title, pages: found ? [{ pdfPage: found.pdfPage, text: found.text.slice(0, 3500) }] : [] };
    }
    const stopWords = new Set(["the","and","with","from","that","this","what","when","where","which","your","about","explain","please","make","give","simple","easy","mujhe","isko","kya","hai","aur","mein","kaise"]);
    const terms = Array.from(new Set((message.toLowerCase().match(/[a-z0-9]{2,}|[\u0900-\u097f]{2,}/g) || []).filter((term) => !stopWords.has(term))));
    const scored = uploadedPdf.pages.map((page) => {
      const text = page.text.toLowerCase();
      return { page, score: terms.reduce((score, term) => score + (text.includes(term) ? 1 : 0), 0) };
    }).sort((a, b) => b.score - a.score || a.page.pdfPage - b.page.pdfPage);
    const chosen = scored.some((item) => item.score > 0)
      ? scored.filter((item) => item.score > 0).slice(0, 4)
      : scored.slice(0, 3);
    return {
      title: uploadedPdf.title,
      pages: chosen.map((item) => ({ pdfPage: item.page.pdfPage, text: item.page.text.slice(0, 3500) }))
    };
  }

  function regenerateLastAnswer() {
    const chat = activeChat();
    if (!chat || !chat.messages.length || pending) return;
    const lastIndex = chat.messages.length - 1;
    if (chat.messages[lastIndex].role !== "assistant") return;
    const lastUser = [...chat.messages.slice(0, lastIndex)].reverse().find((message) => message.role === "user");
    if (!lastUser) return;
    const prompt = lastUser.content;
    chat.messages = chat.messages.slice(0, lastIndex);
    if (chat.pinned) persistPinnedChats();
    renderConversation();
    sendMessage(prompt, { addUserMessage: false, regenerate: true });
  }

  function runStudyTool(kind) {
    const prompts = {
      quiz: "Create a short quiz on the topic we were discussing. Ask one question at a time, wait for my answer, then explain whether it is correct.",
      flashcards: "Create 8 concise question-and-answer flashcards for the topic we were discussing. Keep them easy to revise.",
      summary: "Summarise the topic we were discussing into clear headings and short revision notes.",
      simpler: "Explain the topic we were discussing in very simple Hinglish with one everyday example."
    };
    sendMessage(prompts[kind] || prompts.summary);
  }

  function exportConversation() {
    const chat = activeChat();
    if (!chat || !chat.messages.length) return;
    const lines = ["EVIL AI — " + chat.title, "StudyShelf conversation", ""];
    chat.messages.forEach((message) => {
      lines.push((message.role === "user" ? "YOU" : "EVIL AI") + ":", message.content, "");
      (message.sources || []).forEach((source, index) => {
        lines.push("[" + (index + 1) + "] " + source.title + (source.url ? " — " + source.url : "") + (source.page ? " — PDF page " + source.page : ""));
      });
      if ((message.sources || []).length) lines.push("");
    });
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = (chat.title || "evil-ai-chat").replace(/[^a-z0-9-_]+/gi, "-").slice(0, 50) + ".txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("Conversation exported as text.");
  }

  function printConversation() {
    if (activeChat() && activeChat().messages.length) window.print();
  }

  async function loadPdf(file) {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      showToast("Please choose a PDF file.");
      pdfFileInput.value = "";
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast("PDF files must be 15 MB or smaller for this upload.");
      pdfFileInput.value = "";
      return;
    }
    pdfStatus.hidden = false;
    pdfStatus.textContent = "Reading PDF…";
    pdfClear.hidden = true;
    try {
      const pdfjs = await import(PDFJS_MODULE);
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = await pdfjs.getDocument({ data: bytes }).promise;
      if (pdf.numPages > 150) throw new Error("This version can read up to 150 pages per upload. Split this PDF into smaller parts.");
      const pages = [];
      let extractedCharacters = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map((item) => typeof item.str === "string" ? item.str : "")
          .filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 3500);
        pages.push({ pdfPage: pageNumber, text: pageText });
        extractedCharacters += pageText.length;
      }
      if (extractedCharacters < 80) throw new Error("This PDF looks scanned or image-only. OCR is needed before its text can be used.");
      uploadedPdf = { title: file.name, pages, totalPages: pdf.numPages };
      sourceContext.value = "";
      pdfStatus.hidden = false;
      pdfStatus.textContent = "📄 " + file.name + " · " + pdf.numPages + " pages";
      pdfClear.hidden = false;
      $("#context-hint").textContent = "PDF loaded in this tab. Ask about a page or topic.";
      showToast("PDF ready. Ask a question about it.");
    } catch (error) {
      uploadedPdf = null;
      pdfStatus.hidden = true;
      pdfClear.hidden = true;
      showToast(error && error.message ? error.message : "Could not read this PDF.");
    } finally {
      pdfFileInput.value = "";
    }
  }

  function clearUploadedPdf() {
    uploadedPdf = null;
    pdfStatus.hidden = true;
    pdfClear.hidden = true;
    pdfStatus.textContent = "";
    $("#context-hint").textContent = sourceContext.value
      ? "Class 9 Science PDF selected."
      : "Current topics can trigger web research automatically.";
    showToast("Uploaded PDF removed from this tab.");
  }

  function startVoiceInput() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      showToast("Voice input is not supported in this browser. Try Chrome.");
      return;
    }
    if (speechRecognition) {
      speechRecognition.stop();
      return;
    }
    const recognition = new Recognition();
    recognition.lang = $("#voice-language").value || "hi-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    let finalTranscript = "";
    const originalText = promptInput.value.trim();
    recognition.onstart = () => {
      voiceButton.classList.add("recording");
      voiceButton.textContent = "■ Stop";
      voiceStatus.textContent = "Listening…";
      voiceStatus.hidden = false;
    };
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += transcript;
        else interim += transcript;
      }
      promptInput.value = [originalText, finalTranscript, interim].filter(Boolean).join(" ").trim();
      resizeInput();
    };
    recognition.onerror = (event) => {
      voiceStatus.textContent = event.error === "not-allowed" ? "Microphone permission blocked." : "Voice input stopped.";
      showToast(voiceStatus.textContent);
    };
    recognition.onend = () => {
      voiceButton.classList.remove("recording");
      voiceButton.textContent = "🎙";
      voiceButton.setAttribute("aria-label", "Start voice input");
      voiceStatus.hidden = true;
      speechRecognition = null;
      resizeInput();
      if (promptInput.value.trim()) promptInput.focus();
    };
    speechRecognition = recognition;
    try { recognition.start(); } catch {
      speechRecognition = null;
      showToast("Could not start the microphone. Try again.");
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


  async function updateLiveClassManagerAccess() {
    const button = $("#manage-live-classes");
    if (!button) return;
    button.hidden = true;
    try {
      const response = await fetch("/api/live-classes", {
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!response.ok) return;
      const data = await response.json().catch(() => ({}));
      button.hidden = data.canManage !== true;
    } catch {
      button.hidden = true;
    }
  }

  async function finishProviderLogin(response, provider) {
    const status = $("#auth-status");
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || (provider + " sign-in failed."));
    const user = data.user || {};
    $("#auth-gate").hidden = true;
    $("#workspace").hidden = false;
    $("#account-controls").hidden = false;
    $("#account-email").textContent = user.email || user.name || (provider + " account");
    await updateLiveClassManagerAccess();
    await loadChats();
    await loadPrivateMemory();
  }

  function setProviderState(provider, configured, activated) {
    const button = provider === "google" ? $("#google-placeholder") : $("#" + provider + "-signin");
    const state = $("#" + provider + "-state");
    if (!button || !state) return;
    button.disabled = true;
    state.textContent = !configured ? "Setup needed" : !activated ? "Activation pending" : "Connecting…";
  }

  async function initializeAuth() {
    const gate = $("#auth-gate");
    const workspace = $("#workspace");
    const status = $("#auth-status");
    const googleHolder = $("#google-signin-button");
    const googlePlaceholder = $("#google-placeholder");

    function showGate(message) {
      gate.hidden = false;
      workspace.hidden = true;
      $("#account-controls").hidden = true;
      status.textContent = message;
    }

    function showWorkspace(user) {
      gate.hidden = true;
      workspace.hidden = false;
      $("#account-controls").hidden = false;
      $("#account-email").textContent = user.email || user.name || "Signed in";
    }

    try {
      const configResponse = await fetch("/api/auth/config", { cache: "no-store" });
      const config = await configResponse.json().catch(() => ({}));
      if (!configResponse.ok) {
        throw new Error("Account setup check returned HTTP " + configResponse.status + ".");
      }
      const providers = config.providers || {};
      const originHint = $("#google-origin-hint");
      if (originHint && config.origin) {
        originHint.hidden = false;
        originHint.textContent = "Google OAuth origin for this page: " + config.origin + ". This exact origin must be registered in Google Cloud Console → OAuth client → Authorized JavaScript origins.";
      }
      setProviderState("google", Boolean(providers.google), Boolean(config.enabled));
      setProviderState("apple", Boolean(providers.apple), Boolean(config.enabled));
      setProviderState("x", Boolean(providers.x), Boolean(config.enabled));

      if (!config.enabled) {
        let reason = "Account activation is OFF in this deployment.";
        if (!providers.google && !providers.apple && !providers.x) {
          reason = "No sign-in provider is configured. The Google Client ID is missing from this deployment.";
        } else if (!config.storageReady) {
          reason = "Secure account storage is not ready. The production D1 binding or SESSION_SECRET (32+ characters) is missing.";
        }
        showGate("EVIL AI sign-in is not ready: " + reason + " Ask the site owner to check the Cloudflare Production environment.");
        return;
      }

      const meResponse = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
      if (meResponse.ok) {
        const me = await meResponse.json();
        showWorkspace(me.user || {});
        await updateLiveClassManagerAccess();
        await loadChats();
        await loadPrivateMemory();
        return;
      }

      showGate("Choose a sign-in provider to access your saved EVIL AI chats.");

      if (providers.google && config.clientId) {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        script.onload = () => {
          if (!window.google?.accounts?.id) {
            status.textContent = "Google sign-in could not load. Check your connection and reload.";
            return;
          }
          window.google.accounts.id.initialize({
            client_id: config.clientId,
            nonce: config.nonce,
            callback: async (credentialResponse) => {
              status.textContent = "Signing in with Google…";
              try {
                const response = await fetch("/api/auth/google", {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json", "Accept": "application/json" },
                  body: JSON.stringify({
                    credential: credentialResponse.credential,
                    csrfToken: config.csrfToken || ""
                  })
                });
                await finishProviderLogin(response, "Google");
              } catch (error) {
                showGate("Google sign-in failed: " + (error.message || "Please try again."));
              }
            },
            auto_select: false,
            cancel_on_tap_outside: true
          });
          googlePlaceholder.hidden = true;
          googleHolder.hidden = false;
          window.google.accounts.id.renderButton(googleHolder, {
            theme: root.dataset.theme === "light" ? "outline" : "filled_black",
            size: "large",
            shape: "pill",
            text: "continue_with",
            width: 320
          });
          $("#google-state").textContent = "Ready";
          status.textContent = "Google sign-in is ready. Choose the Google account listed as a test user.";
        };
        script.onerror = () => {
          status.textContent = "Google sign-in could not load from accounts.google.com. Check the browser connection or extensions, then reload.";
        };
        document.head.appendChild(script);
      }

      if (providers.apple) {
        try {
          const appleConfigResponse = await fetch("/api/auth/apple/config", {
            credentials: "same-origin",
            cache: "no-store"
          });
          const appleConfig = await appleConfigResponse.json();
          if (appleConfigResponse.ok && appleConfig.enabled) {
            const script = document.createElement("script");
            script.src = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
            script.async = true;
            script.onload = () => {
              if (!window.AppleID?.auth) {
                status.textContent = "Apple sign-in could not load.";
                return;
              }
              window.AppleID.auth.init({
                clientId: appleConfig.clientId,
                scope: "name email",
                redirectURI: appleConfig.redirectUri,
                state: appleConfig.state,
                nonce: appleConfig.nonce,
                usePopup: true
              });
              $("#apple-signin").disabled = false;
              $("#apple-state").textContent = "Ready";
              $("#apple-signin").addEventListener("click", async () => {
                status.textContent = "Signing in with Apple…";
                try {
                  const result = await window.AppleID.auth.signIn();
                  const identityToken = result?.authorization?.id_token;
                  if (!identityToken) throw new Error("Apple did not return an identity token.");
                  if (result?.authorization?.state !== appleConfig.state) {
                    throw new Error("Apple sign-in state could not be verified.");
                  }
                  const response = await fetch("/api/auth/apple/verify", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json", "Accept": "application/json" },
                    body: JSON.stringify({
                      identityToken,
                      state: appleConfig.state,
                      user: result.user || null
                    })
                  });
                  await finishProviderLogin(response, "Apple");
                } catch (error) {
                  showGate("Apple sign-in failed: " + (error.message || "Please try again."));
                }
              });
            };
            script.onerror = () => { status.textContent = "Apple sign-in could not load."; };
            document.head.appendChild(script);
          }
        } catch {
          status.textContent = "Apple sign-in setup could not be checked.";
        }
      }

      if (providers.x) {
        $("#x-signin").addEventListener("click", () => {
          window.location.assign("/api/auth/x/start");
        });
        $("#x-signin").disabled = false;
        $("#x-state").textContent = "Ready";
      }

      const loginStatus = new URLSearchParams(window.location.search).get("login");
      if (loginStatus && loginStatus !== "success") {
        status.textContent = loginStatus === "setup"
          ? "X sign-in is not configured yet."
          : "X sign-in could not finish. Please try again.";
      }
    } catch (error) {
      const detail = error && error.message ? error.message : "Network or Cloudflare Pages error.";
      showGate("Could not check account setup: " + detail + " Please reload once. If it continues, share this exact message with StudyShelf support.");
    }
  }

  $("#manage-live-classes").addEventListener("click", () => {
    window.location.assign("/live-admin/");
  });

  $("#sign-out").addEventListener("click", async () => {
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); } catch {}
    window.location.reload();
  });

  $("#delete-account").addEventListener("click", async () => {
    const confirmed = window.confirm("Permanently delete your EVIL AI account and all saved chats? This cannot be undone.");
    if (!confirmed) return;
    try {
      const response = await fetch("/api/auth/delete-account", {
        method: "DELETE",
        credentials: "same-origin"
      });
      if (!response.ok) throw new Error("Account could not be deleted.");
      window.location.reload();
    } catch {
      showToast("Account deletion failed. Please try again.");
    }
  });

  $("#theme-toggle").addEventListener("click", () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });
  $("#new-chat").addEventListener("click", createChat);
  $("#pin-active-chat").addEventListener("click", () => {
    const chat = activeChat();
    if (chat) togglePin(chat.id);
  });
  $("#export-chat").addEventListener("click", exportConversation);
  $("#print-chat").addEventListener("click", printConversation);
  $("#voice-input").addEventListener("click", startVoiceInput);
  $("#pdf-clear").addEventListener("click", clearUploadedPdf);
  $("#pdf-file").addEventListener("change", () => loadPdf(pdfFileInput.files && pdfFileInput.files[0]));
  chatSearch.addEventListener("input", renderChatList);
  document.querySelectorAll("[data-study-tool]").forEach((button) => {
    button.addEventListener("click", () => runStudyTool(button.dataset.studyTool));
  });
  $("#refresh-status").addEventListener("click", refreshStatus);
  $("#agent-memory-save").addEventListener("click", savePrivateMemory);
  $("#agent-memory-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      savePrivateMemory();
    }
  });
  document.querySelectorAll("[data-team-type]").forEach((button) => {
    button.addEventListener("click", () => {
      if (pending) {
        showToast("Wait until the current team finishes its run.");
        return;
      }
      applyAgentTeamType(button.dataset.teamType);
    });
  });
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
    button.addEventListener("click", async () => {
      if (!activeChat()) await createChat();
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
    if (event.key === "Escape") {
      closeMobileSidebar();
      if (speechRecognition) speechRecognition.stop();
    }
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) {
      event.preventDefault();
      promptInput.focus();
    }
  });

  initTheme();
  applyAgentTeamType(activeTeamType);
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

  refreshStatus();
  initializeAuth();
})();