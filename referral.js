(() => {
  "use strict";
  const root = document.getElementById("live-access");
  if (!root) return;

  const $ = (id) => document.getElementById(id);
  const VISITOR_KEY = "studyshelf.referral.visitor.v1";
  const CODE_KEY = "studyshelf.referral.code.v1";
  const COOKIE_KEY = "ss_ref_visitor";
  const GOAL = 10;
  let visitorId = "";
  let myCode = "";
  let refreshing = false;
  let loadingClasses = false;
  let classesLoadedAt = 0;

  function randomToken() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20, 32);
  }

  function readCookie(name) {
    const prefix = name + "=";
    for (const part of document.cookie.split(";")) {
      const item = part.trim();
      if (item.startsWith(prefix)) return decodeURIComponent(item.slice(prefix.length));
    }
    return "";
  }

  function writeVisitorCookie(value) {
    document.cookie = COOKIE_KEY + "=" + encodeURIComponent(value) + "; Path=/; Max-Age=31536000; SameSite=Lax; Secure";
  }

  function getStoredIdentity() {
    try {
      const cookieId = readCookie(COOKIE_KEY);
      const savedId = localStorage.getItem(VISITOR_KEY) || "";
      visitorId = /^[a-f0-9-]{36}$/i.test(cookieId)
        ? cookieId
        : (/^[a-f0-9-]{36}$/i.test(savedId) ? savedId : randomToken());
      writeVisitorCookie(visitorId);
      localStorage.setItem(VISITOR_KEY, visitorId);
      myCode = (localStorage.getItem(CODE_KEY) || "").toUpperCase();
    } catch (_) {
      throw new Error("This browser is blocking site storage. Allow cookies and site storage for StudyShelf, then reload.");
    }
  }

  async function request(payload) {
    const response = await fetch("/api/referrals", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        STORAGE_NOT_READY: "Invite storage is not connected on this site yet. Please try again later.",
        INVALID_ORIGIN: "The invite request came from an unrecognised page. Reload StudyShelf.",
        INVITE_NOT_FOUND: "This invite link is old or invalid. Ask your friend to copy a fresh invite link."
      };
      throw new Error(messages[data.error] || data.message || "Invite progress could not be loaded. Please try again.");
    }
    return data;
  }

  function inviteUrl() {
    const url = new URL("/api/referrals/visit", window.location.origin);
    url.searchParams.set("code", myCode);
    return url.toString();
  }

  function setFeedback(message, isError = false) {
    const node = $("referral-feedback");
    node.textContent = message;
    node.classList.toggle("is-error", isError);
  }

  function paint(data) {
    const count = Math.max(0, Math.min(GOAL, Number(data.count) || 0));
    const unlocked = Boolean(data.unlocked);
    $("referral-count").innerHTML = count + ' <small>/ 10</small>';
    $("referral-progress-fill").style.width = (count / GOAL * 100) + "%";
    $("referral-progress").setAttribute("aria-valuenow", String(count));
    $("live-access-status").textContent = unlocked ? "UNLOCKED" : "LOCKED";
    $("live-access-status").classList.toggle("is-unlocked", unlocked);
    $("live-class-locked").hidden = unlocked;
    $("live-class-unlocked").hidden = !unlocked;

    if (!unlocked) {
      setFeedback(count === 0
        ? "Your personal invite link is ready. Share that link—not the plain homepage URL."
        : (GOAL - count) + " more unique invite open" + (GOAL - count === 1 ? "" : "s") + " to unlock.");
      return;
    }

    setFeedback("Live Class access unlocked on this browser.");
    loadLiveClasses();
    const live = data.liveClass || {};
    const isLive = live.status === "live" && /^https:\/\//i.test(live.watchUrl || "");
    $("live-class-state").textContent = isLive ? "LIVE NOW" : "COMING SOON";
    $("live-class-state").classList.toggle("is-live", isLive);
    $("live-class-title").textContent = live.title || "Live SST Class";
    $("live-class-note").textContent = live.note || (isLive
      ? "An official live session is available now."
      : "Chapter-wise SST live sessions will appear here when an official class is scheduled. Check back soon.");
    const watch = $("live-watch-link");
    watch.hidden = !isLive;
    if (isLive) watch.href = live.watchUrl;
    else watch.removeAttribute("href");
  }

  function safeClassUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.href : "";
    } catch (_) {
      return "";
    }
  }

  function classTime(value) {
    return value
      ? new Date(Number(value) * 1000).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short"
        }) + " IST"
      : "Time to be announced";
  }

  function addClassText(parent, tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value || "";
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }

  async function loadLiveClasses(force = false) {
    const shell = $("live-class-library");
    const list = $("live-class-list");
    if (!shell || !list || loadingClasses) return;
    if (!force && Date.now() - classesLoadedAt < 30000) return;
    loadingClasses = true;
    try {
      const response = await fetch("/api/live-classes", {
        credentials: "same-origin",
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Class list could not load.");
      shell.hidden = false;
      list.replaceChildren();

      const heading = shell.querySelector(".live-class-library-heading");
      let managerLink = shell.querySelector(".live-class-manager-link");
      if (data.canManage && !managerLink) {
        managerLink = document.createElement("a");
        managerLink.className = "live-class-manager-link";
        managerLink.href = "/live-admin/";
        managerLink.textContent = "Manage classes";
        heading.appendChild(managerLink);
      } else if (!data.canManage && managerLink) {
        managerLink.remove();
      }

      const classes = Array.isArray(data.classes) ? data.classes : [];
      if (!classes.length) {
        addClassText(list, "p", "No upcoming or saved classes yet. Check back for the next schedule.", "live-class-empty");
        classesLoadedAt = Date.now();
        return;
      }

      for (const item of classes) {
        const card = document.createElement("article");
        card.className = "live-saved-class";
        if (item.imageUrl && safeClassUrl(item.imageUrl)) {
          const photo = document.createElement("img");
          photo.className = "live-saved-class-photo";
          photo.src = safeClassUrl(item.imageUrl);
          photo.alt = item.teacherName || "Class teacher";
          photo.loading = "lazy";
          card.appendChild(photo);
        }
        const content = document.createElement("div");
        content.className = "live-saved-class-content";
        const hasReplay = Boolean(safeClassUrl(item.replayUrl));
        const isBonusLesson = item.resourceType === "external-lesson";
        const statusLabel = isBonusLesson ? "BONUS LESSON UNLOCKED"
          : item.status === "live" ? "LIVE NOW"
          : item.status === "backlog" ? "BACKLOG"
          : item.status === "completed" && hasReplay ? "REPLAY AVAILABLE"
          : item.status === "completed" ? "CLASS DETAILS SAVED"
          : "UPCOMING";
        addClassText(content, "span", statusLabel, "live-saved-class-status " + (item.status === "live" ? "is-live" : ""));
        addClassText(content, "h5", item.title, "live-saved-class-title");
        addClassText(content, "p", isBonusLesson ? "Mathematics · Shobhit Nirwan" : (item.teacherName || "StudyShelf") + " · " + classTime(item.startsAt), "live-saved-class-meta");
        if (item.description) addClassText(content, "p", item.description, "live-saved-class-description");

        const replayUrl = safeClassUrl(item.replayUrl);
        const classPageUrl = safeClassUrl(item.joinUrl);
        const actionUrl = item.status === "completed" && replayUrl
          ? replayUrl
          : item.status === "live" ? classPageUrl
          : item.status === "backlog" || item.status === "completed" ? classPageUrl : "";
        if (actionUrl) {
          const link = document.createElement("a");
          link.className = "live-saved-class-link";
          link.href = actionUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = isBonusLesson ? "Open bonus lesson ↗"
            : item.status === "completed" && replayUrl
              ? "Watch saved replay ↗"
              : item.status === "backlog" || item.status === "completed"
                ? "Open class page to catch up ↗"
                : "Join live class ↗";
          content.appendChild(link);
        } else if (item.status === "backlog" || item.status === "completed") {
          addClassText(content, "p", "This class is kept in your backlog. The replay link will appear here when officially available.", "live-saved-class-meta");
        } else if (item.status === "scheduled") {
          addClassText(content, "p", "The join button will appear when the class goes live.", "live-saved-class-meta");
        }
        card.appendChild(content);
        list.appendChild(card);
      }
      classesLoadedAt = Date.now();
    } catch (error) {
      shell.hidden = false;
      list.replaceChildren();
      addClassText(list, "p", error.message || "Class list could not load. Please refresh.", "live-class-empty");
    } finally {
      loadingClasses = false;
    }
  }

  async function refreshCount(showMessage = false) {
    if (refreshing || !visitorId || document.visibilityState !== "visible") return;
    refreshing = true;
    try {
      const latest = await request({ action: "summary", visitorId });
      paint(latest);
      if (showMessage) setFeedback("Progress refreshed just now.");
    } catch (error) {
      if (showMessage) setFeedback(error.message, true);
    } finally {
      refreshing = false;
    }
  }

  function showInviteResult() {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("invite");
    const messages = {
      counted: ["Invite recorded successfully! Your friend has been added to the progress.", false],
      duplicate: ["This browser has already been counted. It cannot add another point.", false],
      used: ["This browser already helped with another invite, so it cannot count twice.", false],
      self: ["Your own invite link does not count toward your progress.", false],
      invalid: ["This invite link is invalid or expired. Ask your friend to share a fresh link.", true],
      error: ["We could not record this invite because the service is unavailable. Please try again.", true],
      preview: ["Your invite link is ready. Open it in a normal browser to record a visit.", false]
    };
    if (!status || !messages[status]) return;
    setFeedback(messages[status][0], messages[status][1]);
    params.delete("invite");
    const clean = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
    window.history.replaceState({}, "", clean);
  }

  async function boot() {
    try {
      getStoredIdentity();
      const proposedCode = /^[A-Z0-9]{12}$/.test(myCode)
        ? myCode
        : randomToken().replace(/-/g, "").slice(0, 12).toUpperCase();

      const data = await request({ action: "profile", visitorId, proposedCode });
      myCode = data.code || proposedCode;
      localStorage.setItem(CODE_KEY, myCode);
      $("referral-url").value = inviteUrl();

      // Backward compatibility for older personal links using ?ref=CODE.
      const params = new URLSearchParams(window.location.search);
      const oldCode = (params.get("ref") || "").trim().toUpperCase();
      if (oldCode && /^[A-Z0-9]{12}$/.test(oldCode) && oldCode !== myCode) {
        const oldVisit = await request({ action: "visit", visitorId, referralCode: oldCode });
        if (oldVisit.visitStatus === "counted") setFeedback("Invite recorded successfully!");
        else if (oldVisit.visitStatus === "already_counted") setFeedback("This browser has already been counted for that invite.");
        else if (oldVisit.visitStatus === "counted_elsewhere") setFeedback("This browser already helped with another invite.");
        params.delete("ref");
        const clean = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
        window.history.replaceState({}, "", clean);
      }

      $("share-invite").addEventListener("click", async () => {
        const url = inviteUrl();
        try {
          if (navigator.share) {
            await navigator.share({
              title: "StudyShelf Live Classes",
              text: "Explore StudyShelf. Open my personal invite link to help unlock the Live Class space.",
              url
            });
            setFeedback("Share completed. Your progress updates when a new browser opens your personal link.");
          } else {
            await navigator.clipboard.writeText(url);
            setFeedback("Personal invite link copied. Send this link to your friends.");
          }
        } catch (error) {
          if (error && error.name === "AbortError") return;
          setFeedback("Could not open sharing. Use Copy personal link instead.", true);
        }
      });

      $("copy-invite").addEventListener("click", async () => {
        const url = inviteUrl();
        try {
          await navigator.clipboard.writeText(url);
          setFeedback("Personal invite link copied. Send this link—not the plain homepage URL.");
        } catch (_) {
          $("referral-url").focus();
          $("referral-url").select();
          setFeedback("Your personal link is selected. Copy it using your browser's Copy option.");
        }
      });

      $("refresh-invite").addEventListener("click", () => refreshCount(true));
      paint(data);
      showInviteResult();

      window.setInterval(() => refreshCount(false), 30000);
      window.addEventListener("focus", () => refreshCount(false));
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") refreshCount(false);
      });
    } catch (error) {
      $("referral-count").innerHTML = '— <small>/ 10</small>';
      $("referral-url").value = "";
      setFeedback(error.message || "Invite progress is temporarily unavailable.", true);
      $("share-invite").disabled = true;
      $("copy-invite").disabled = true;
      $("refresh-invite").disabled = true;
    }
  }

  boot();
})();
