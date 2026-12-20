(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const COOKIE_NAME = "ss_ref_visitor";
  const LOCAL_KEY = "studyshelf.referral.visitor.v1";
  const state = { classes: [], progress: {}, selectedId: "" };

  function validId(value) { return /^[a-f0-9-]{36}$/i.test(value || ""); }
  function readCookie(name) {
    const prefix = name + "=";
    for (const part of document.cookie.split(";")) {
      const item = part.trim();
      if (item.startsWith(prefix)) {
        try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
      }
    }
    return "";
  }
  function ensureVisitorCookie() {
    let id = readCookie(COOKIE_NAME);
    if (!validId(id)) {
      try { id = localStorage.getItem(LOCAL_KEY) || ""; } catch { id = ""; }
    }
    if (!validId(id)) {
      id = window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : "";
    }
    if (!validId(id)) throw new Error("This browser could not create a saved class profile. Enable cookies and site storage, then reload.");
    document.cookie = COOKIE_NAME + "=" + encodeURIComponent(id) + "; Path=/; Max-Age=31536000; SameSite=Lax; Secure";
    try { localStorage.setItem(LOCAL_KEY, id); } catch (_) {}
  }

  function safeUrl(value) {
    try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; }
    catch (_) { return ""; }
  }
  function addText(parent, tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value || "";
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }
  function classDate(value) {
    return value ? new Date(Number(value) * 1000).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short"
    }) + " IST" : "Time to be announced";
  }
  function classStatus(item) {
    return item.status === "live" ? "LIVE NOW"
      : item.status === "scheduled" ? "UPCOMING"
      : item.status === "completed" && safeUrl(item.replayUrl) ? "REPLAY AVAILABLE"
      : item.status === "completed" ? "CLASS DETAILS SAVED"
      : "BACKLOG";
  }
  function progressLabel(status) {
    return status === "started" ? "STARTED"
      : status === "watched" ? "WATCHED"
      : status === "partial" ? "PARTIALLY WATCHED"
      : status === "missed" ? "MISSED"
      : "NOT OPENED";
  }
  function progressDescription(status) {
    return status === "started" ? "You opened this class. Update your status after returning."
      : status === "watched" ? "You marked this class as watched."
      : status === "partial" ? "You marked this class as partially watched."
      : status === "missed" ? "You marked this class as missed."
      : "No watch status saved yet.";
  }
  function statusClass(status) {
    return status === "live" ? "is-live"
      : status === "backlog" || status === "completed" ? "is-backlog"
      : "is-progress";
  }
  function artClass(item) {
    const text = (item.title + " " + (item.description || "")).toLowerCase();
    return text.includes("science") ? "is-science"
      : text.includes("math") ? "is-maths"
      : text.includes("sst") || text.includes("social") ? "is-sst" : "";
  }
  function setNotice(message, isError) {
    const node = $("shelf-notice");
    node.textContent = message || "";
    node.classList.toggle("is-error", Boolean(isError));
  }
  function renderList() {
    $("class-detail-view").hidden = true;
    $("class-list-view").hidden = false;
    $("page-title").innerHTML = "Your Live Class <em>Shelf.</em>";
    $("page-subtitle").textContent = "Every class, kept together. Return whenever you're ready.";
    const grid = $("class-grid");
    grid.replaceChildren();
    $("class-count").textContent = state.classes.length + (state.classes.length === 1 ? " CLASS" : " CLASSES");
    if (!state.classes.length) {
      addText(grid, "p", "No classes have been saved here yet. Your upcoming sessions and class history will appear here.", "live-shelf-empty");
      return;
    }
    for (const item of state.classes) {
      const link = document.createElement("a");
      link.className = "live-shelf-class-card";
      link.href = "/live-classes/?id=" + encodeURIComponent(item.id);
      const cover = document.createElement("div");
      cover.className = "live-shelf-card-cover " + artClass(item);
      addText(cover, "span", classStatus(item), "live-shelf-cover-kicker");
      addText(cover, "div", item.title, "live-shelf-cover-title");
      addText(cover, "div", "CLASS 09 · STUDYSHELF", "live-shelf-cover-footer");
      const photoUrl = safeUrl(item.imageUrl);
      if (photoUrl) {
        const photo = document.createElement("img");
        photo.className = "live-shelf-card-photo";
        photo.src = photoUrl;
        photo.alt = item.teacherName || "Class teacher";
        photo.loading = "lazy";
        cover.appendChild(photo);
      }
      const body = document.createElement("div");
      body.className = "live-shelf-card-body";
      const meta = document.createElement("div");
      meta.className = "live-shelf-card-meta";
      addText(meta, "span", classStatus(item), "live-shelf-pill " + statusClass(item));
      const savedStatus = (state.progress[item.id] || {}).status || "";
      addText(meta, "span", progressLabel(savedStatus), "live-shelf-pill");
      addText(body, "div", item.teacherName || "StudyShelf", "live-shelf-overline");
      addText(body, "h3", item.title, "");
      addText(body, "p", classDate(item.startsAt), "");
      const footer = document.createElement("div");
      footer.className = "live-shelf-card-footer";
      addText(footer, "span", savedStatus ? progressDescription(savedStatus) : "Open class details and save your watch status.", "");
      addText(footer, "span", "Open ↗", "");
      body.append(meta, footer);
      link.append(cover, body);
      grid.appendChild(link);
    }
  }

  function progressButton(parent, label, status, active, classId) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "live-shelf-progress-choice" + (active ? " is-active" : "");
    button.textContent = label;
    button.addEventListener("click", () => saveProgress(classId, status));
    parent.appendChild(button);
  }

  async function saveProgress(classId, status, options = {}) {
    const note = $("live-shelf-saved-note");
    if (note && !options.quiet) note.textContent = "Saving your status…";
    try {
      const response = await fetch("/api/class-progress", {
        method: "POST",
        credentials: "same-origin",
        keepalive: Boolean(options.keepalive),
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ classId, status })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.saved) throw new Error(data.message || "Your status could not be saved.");
      state.progress[classId] = { status: data.status, updatedAt: data.updatedAt };
      const selected = state.classes.find((item) => item.id === classId);
      if (selected && state.selectedId === classId) renderDetail(selected);
      else renderList();
      const savedNote = $("live-shelf-saved-note");
      if (savedNote) savedNote.textContent = "Saved to your Live Class Shelf.";
      return true;
    } catch (error) {
      if (note && !options.quiet) note.textContent = error.message || "Your status could not be saved. Please try again.";
      return false;
    }
  }

  function renderDetail(item) {
    $("class-list-view").hidden = true;
    $("class-detail-view").hidden = false;
    $("page-title").innerHTML = "Class <em>details.</em>";
    $("page-subtitle").textContent = "Your session details and saved watch status.";
    const root = $("class-detail");
    root.replaceChildren();
    const card = document.createElement("article");
    card.className = "live-shelf-detail-card";
    const cover = document.createElement("div");
    cover.className = "live-shelf-detail-cover " + artClass(item);
    const wrap = document.createElement("div");
    wrap.className = "live-shelf-detail-title-wrap";
    addText(wrap, "div", "STUDYSHELF · CLASS 09 · " + classStatus(item), "live-shelf-detail-kicker");
    addText(wrap, "h2", item.title, "");
    addText(wrap, "p", item.teacherName || "StudyShelf", "");
    cover.appendChild(wrap);
    const photoUrl = safeUrl(item.imageUrl);
    if (photoUrl) {
      const photo = document.createElement("img");
      photo.className = "live-shelf-detail-photo";
      photo.src = photoUrl;
      photo.alt = item.teacherName || "Class teacher";
      photo.loading = "lazy";
      cover.appendChild(photo);
    }
    const body = document.createElement("div");
    body.className = "live-shelf-detail-body";
    const info = document.createElement("div");
    info.className = "live-shelf-info-grid";
    const itemInfo = [
      ["CLASS STATUS", classStatus(item)],
      ["SCHEDULED TIME", classDate(item.startsAt)],
      ["TEACHER", item.teacherName || "StudyShelf"],
      ["YOUR WATCH STATUS", progressLabel((state.progress[item.id] || {}).status || "")]
    ];
    itemInfo.forEach((entry) => {
      const block = document.createElement("div");
      block.className = "live-shelf-info";
      addText(block, "span", entry[0], "");
      addText(block, "strong", entry[1], "");
      info.appendChild(block);
    });
    body.appendChild(info);
    if (item.description) addText(body, "p", item.description, "live-shelf-detail-copy");

    const saved = (state.progress[item.id] || {}).status || "";
    const panel = document.createElement("section");
    panel.className = "live-shelf-progress-panel";
    addText(panel, "h3", "Your watch status", "");
    addText(panel, "p", "After returning from the class, choose what best describes your session. This status is saved to this browser's StudyShelf class history.", "");
    const options = document.createElement("div");
    options.className = "live-shelf-progress-options";
    progressButton(options, "Watched", "watched", saved === "watched", item.id);
    progressButton(options, "Partially watched", "partial", saved === "partial", item.id);
    progressButton(options, "Missed", "missed", saved === "missed", item.id);
    panel.appendChild(options);
    addText(panel, "div", saved ? "Saved · " + progressLabel(saved) : "No watch status saved yet.", "live-shelf-saved-note");
    body.appendChild(panel);

    const actions = document.createElement("div");
    actions.className = "live-shelf-detail-actions";
    const replayUrl = safeUrl(item.replayUrl);
    const joinUrl = safeUrl(item.joinUrl);
    let actionUrl = "";
    let actionLabel = "";
    if (item.status === "live" && joinUrl) {
      actionUrl = joinUrl;
      actionLabel = "Join live class ↗";
    } else if ((item.status === "backlog" || item.status === "completed") && replayUrl) {
      actionUrl = replayUrl;
      actionLabel = "Watch saved replay ↗";
    } else if ((item.status === "backlog" || item.status === "completed") && joinUrl) {
      actionUrl = joinUrl;
      actionLabel = "Open class page ↗";
    }
    if (actionUrl) {
      const action = document.createElement("a");
      action.className = "live-shelf-primary";
      action.href = actionUrl;
      action.target = "_blank";
      action.rel = "noopener noreferrer";
      action.textContent = actionLabel;
      action.addEventListener("click", () => {
        saveProgress(item.id, "started", { quiet: true, keepalive: true });
      });
      actions.appendChild(action);
    } else {
      const disabled = document.createElement("span");
      disabled.className = "live-shelf-primary is-disabled";
      disabled.textContent = item.status === "scheduled" ? "Join link available when live" : "Class link unavailable";
      actions.appendChild(disabled);
    }
    const back = document.createElement("a");
    back.className = "live-shelf-secondary";
    back.href = "/live-classes/";
    back.textContent = "Back to all classes";
    actions.appendChild(back);
    body.appendChild(actions);
    card.append(cover, body);
    root.appendChild(card);
  }

  async function loadInviteProgress() {
    const visitorId = readCookie(COOKIE_NAME);
    if (!validId(visitorId)) return;
    try {
      const response = await fetch("/api/referrals", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ action: "summary", visitorId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return;
      const count = Math.max(0, Math.min(10, Number(data.count) || 0));
      const label = $("locked-invite-count");
      const fill = $("locked-invite-fill");
      if (label) label.textContent = count + " / 10";
      if (fill) fill.style.width = (count / 10 * 100) + "%";
    } catch (_) {}
  }

  async function boot() {
    try {
      ensureVisitorCookie();
      const classesResponse = await fetch("/api/live-classes", { credentials: "same-origin", cache: "no-store" });
      const classData = await classesResponse.json().catch(() => ({}));
      if (!classesResponse.ok) throw new Error(classData.message || "Live classes could not be loaded.");
      if (!classData.unlocked) {
        $("class-list-view").hidden = true;
        $("class-detail-view").hidden = true;
        $("locked-view").hidden = false;
        setNotice("Complete the 10-invite unlock first. Your class shelf will open here afterwards.", false);
        await loadInviteProgress();
        return;
      }
      const progressResponse = await fetch("/api/class-progress", { credentials: "same-origin", cache: "no-store" });
      const progressData = await progressResponse.json().catch(() => ({}));
      state.classes = Array.isArray(classData.classes) ? classData.classes : [];
      (Array.isArray(progressData.progress) ? progressData.progress : []).forEach((entry) => {
        if (entry && entry.classId) state.progress[entry.classId] = entry;
      });
      const requestedId = new URLSearchParams(window.location.search).get("id") || "";
      const selected = state.classes.find((item) => item.id === requestedId);
      if (selected) {
        state.selectedId = selected.id;
        renderDetail(selected);
        setNotice("Your saved class history is ready.", false);
      } else {
        state.selectedId = "";
        renderList();
        setNotice("Your saved class history is ready.", false);
      }
    } catch (error) {
      setNotice(error.message || "Your class shelf could not load. Please reload.", true);
    }
  }

  boot();
})();
