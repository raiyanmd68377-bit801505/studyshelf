(() => {
  "use strict";
  const root = document.getElementById("live-access");
  if (!root) return;

  const $ = (id) => document.getElementById(id);
  const VISITOR_KEY = "studyshelf.referral.visitor.v1";
  const CODE_KEY = "studyshelf.referral.code.v1";
  const GOAL = 10;

  function stored(key, create) {
    try {
      let value = localStorage.getItem(key);
      if (!value) {
        value = create();
        localStorage.setItem(key, value);
      }
      return value;
    } catch (_) {
      throw new Error("Browser storage is unavailable. Enable site storage to use invite progress.");
    }
  }

  function randomToken() {
    if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function request(payload) {
    const response = await fetch("/api/referrals", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "Invite progress could not be loaded.");
    return data;
  }

  function inviteUrl(code) {
    const url = new URL("/", window.location.origin);
    url.searchParams.set("ref", code);
    url.hash = "live-access";
    return url.toString();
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
      $("referral-feedback").textContent = count === 0
        ? "Your invite link is ready. Share it to begin."
        : (GOAL - count) + " more unique invite open" + (GOAL - count === 1 ? "" : "s") + " to unlock.";
      return;
    }

    $("referral-feedback").textContent = "Live Class access unlocked on this browser.";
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

  async function boot() {
    try {
      const visitorId = stored(VISITOR_KEY, randomToken);
      let proposedCode = stored(CODE_KEY, () => randomToken().replace(/-/g, "").slice(0, 12).toUpperCase());
      let data = await request({ action: "profile", visitorId, proposedCode });
      if (data.code && data.code !== proposedCode) {
        proposedCode = data.code;
        localStorage.setItem(CODE_KEY, proposedCode);
      }

      const params = new URLSearchParams(window.location.search);
      const incomingCode = (params.get("ref") || "").trim().toUpperCase();
      if (incomingCode && /^[A-Z0-9]{12}$/.test(incomingCode)) {
        if (incomingCode !== proposedCode) {
          data = await request({ action: "visit", visitorId, referralCode: incomingCode });
        }
        params.delete("ref");
        const cleanUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
        window.history.replaceState({}, "", cleanUrl);
      }

      $("share-invite").addEventListener("click", async () => {
        const url = inviteUrl(data.code || proposedCode);
        try {
          if (navigator.share) {
            await navigator.share({ title: "StudyShelf Live Classes", text: "Explore StudyShelf and unlock the Live Class space with me.", url });
            $("referral-feedback").textContent = "Invite sheet opened. Your progress increases when a new browser opens the link.";
          } else {
            await navigator.clipboard.writeText(url);
            $("referral-feedback").textContent = "Invite link copied. Send it to your friends.";
          }
        } catch (error) {
          if (error && error.name === "AbortError") return;
          $("referral-feedback").textContent = "Could not share automatically. Use Copy invite link instead.";
        }
      });
      $("copy-invite").addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(inviteUrl(data.code || proposedCode));
          $("referral-feedback").textContent = "Invite link copied. Send it to your friends.";
        } catch (_) {
          $("referral-feedback").textContent = "Copy is unavailable in this browser. Use Share with friends.";
        }
      });

      paint(data);
      window.setInterval(async () => {
        if (document.visibilityState !== "visible") return;
        try {
          const latest = await request({ action: "summary", visitorId });
          data = latest;
          paint(latest);
        } catch (_) {}
      }, 60000);
    } catch (error) {
      $("referral-count").innerHTML = '— <small>/ 10</small>';
      $("referral-feedback").textContent = error.message || "Invite progress is temporarily unavailable.";
      $("share-invite").disabled = true;
      $("copy-invite").disabled = true;
    }
  }

  boot();
})();
