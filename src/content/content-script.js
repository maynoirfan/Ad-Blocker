(() => {
  "use strict";

  const TOP_ORIGINS = new Set(["https://www.youtube.com", "https://m.youtube.com"]);
  if (window.top !== window || location.pathname.startsWith("/embed/")) return;
  if (!TOP_ORIGINS.has(location.origin)) return;
  document.documentElement.dataset.ytAdShieldLoaded = "true";

  const cosmeticSelectors = [
    "ytd-promoted-sparkles-web-renderer",
    "ytd-promoted-video-renderer",
    "ytd-in-feed-ad-layout-renderer",
    "ytd-display-ad-renderer",
    "ytd-ad-slot-renderer",
    "ytd-banner-promo-renderer",
    "ytd-action-companion-ad-renderer",
    "ytd-companion-ad-renderer",
    "ytd-engagement-panel-section-list-renderer[target-id=\"engagement-panel-ads\"]",
    "ytm-promoted-video-renderer",
    "ytm-in-feed-ad-layout-renderer"
  ];
  const skipSelectors = [
    ".ytp-ad-skip-button", ".ytp-ad-skip-button-modern", ".ytp-skip-ad-button",
    ".ytp-ad-skip-button-container button", ".ytp-skip-ad button",
    "button:has(.ytp-skip-ad-button__text)", "button:has(.ytp-ad-skip-button-text)",
    ".ytp-ad-module button[aria-label='Skip ad' i]",
    ".ytp-ad-module button[aria-label='Skip ads' i]"
  ].join(",");

  let settings = null;
  let observer = null;
  let processingTimer = null;
  let settingsRevision = 0;
  let adPollTimer = null;
  let mutedVideo = null;
  let savedMuteState = null;
  const hiddenElements = new Map();
  let adHandledForCurrentState = false;
  let attempts = new WeakMap();

  function isVisible(element) {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.visibility !== "hidden" &&
      style.display !== "none" &&
      rect.width > 0 &&
      rect.height > 0 &&
      !element.matches(":disabled") &&
      !element.closest('[aria-disabled="true"], [aria-hidden="true"], [inert], [hidden]') &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }

  function sendMessage(message) {
    try {
      chrome.runtime.sendMessage(message, () => { void chrome.runtime.lastError; });
    } catch {
      // The page is protected even when the service worker is restarting.
    }
  }

  function hideCosmetics() {
    if (!settings?.protectionEnabled || settings.recoveryMode || !settings.sponsoredFilteringEnabled) return;
    for (const element of hiddenElements.keys()) {
      if (!element.isConnected) hiddenElements.delete(element);
    }
    let additions = 0;
    for (const selector of cosmeticSelectors) {
      if (selector.startsWith("ytm-") && !settings.shortsProtectionEnabled) continue;
      document.querySelectorAll(selector).forEach((element) => {
        if (hiddenElements.has(element)) return;
        hiddenElements.set(element, { hidden: element.getAttribute("data-yt-ad-shield-hidden"), ariaHidden: element.getAttribute("aria-hidden") });
        element.dataset.ytAdShieldHidden = "true";
        element.setAttribute("aria-hidden", "true");
        additions += 1;
      });
    }
    if (additions > 0) sendMessage({ type: "recordHidden", count: additions, surface: "content" });
  }

  function restoreCosmetics() {
    for (const [element, original] of hiddenElements) {
      if (original.hidden === null) element.removeAttribute("data-yt-ad-shield-hidden");
      else element.setAttribute("data-yt-ad-shield-hidden", original.hidden);
      if (original.ariaHidden === null) element.removeAttribute("aria-hidden");
      else element.setAttribute("aria-hidden", original.ariaHidden);
    }
    hiddenElements.clear();
  }

  function restoreMute() {
    if (mutedVideo) {
      mutedVideo.muted = savedMuteState;
    }
    mutedVideo = null;
    savedMuteState = null;
  }

  function restoreVideoState() {
    if (adPollTimer) {
      clearInterval(adPollTimer);
      adPollTimer = null;
    }
    adHandledForCurrentState = false;
    attempts = new WeakMap();
    restoreMute();
  }

  function findControl(player, selector) {
    if (player) {
      const local = Array.from(player.querySelectorAll(selector)).find(isVisible);
      if (local) return local;
    }
    // The ad overlay can be a sibling of the video player. Avoid other players.
    for (const element of document.querySelectorAll(selector)) {
      const owner = element.closest("#movie_player, .html5-video-player, ytm-player");
      if (player && owner && !owner.contains(player)) continue;
      if (!owner && !element.closest("ytd-player, .ytp-ad-module, .video-ads")) continue;
      if (isVisible(element)) return element;
    }
    return null;
  }

  function skipAvailableAds() {
    if (!settings?.protectionEnabled || settings.recoveryMode || !settings.videoSkippingEnabled ||
        location.pathname.startsWith("/embed/")) {
      restoreVideoState();
      return;
    }
    const player = document.querySelector(
      "#movie_player.ad-showing, #movie_player.ad-interrupting, .html5-video-player.ad-showing, .html5-video-player.ad-interrupting, ytm-player.ad-showing, ytm-player.ad-interrupting"
    );
    const control = findControl(player, skipSelectors) ||
      findControl(player, "button.ytp-ad-overlay-close-button");
    if (!player && !control) {
      restoreVideoState();
      return;
    }

    // Never seek or change playback speed on a media element shared with the main video.
    const video = player && (player.querySelector("video.html5-main-video") || player.querySelector("video"));
    if (mutedVideo && mutedVideo !== video) restoreMute();
    if (video && !mutedVideo) {
      mutedVideo = video;
      savedMuteState = video.muted;
    }
    if (video && !video.muted) video.muted = true;
    if (!adPollTimer) adPollTimer = setInterval(skipAvailableAds, 150);

    // Re-arm a reused button after a countdown. Retry ignored clicks at most twice.
    if (!control) {
      attempts = new WeakMap();
      return;
    }
    const now = performance.now();
    const previous = attempts.get(control);
    if (previous && (previous.count >= 3 || now - previous.time < 850)) return;
    attempts.set(control, { count: (previous?.count || 0) + 1, time: now });
    control.click();
    if (!adHandledForCurrentState) {
      adHandledForCurrentState = true;
      sendMessage({ type: "recordSkip", surface: "content" });
    }
  }

  function processMutations() {
    if (!settings?.protectionEnabled || settings.recoveryMode) return;
    hideCosmetics();
    skipAvailableAds();
  }

  function scheduleProcessing() {
    // Player progress updates must not continually postpone the first scan.
    if (processingTimer) return;
    processingTimer = setTimeout(() => {
      processingTimer = null;
      processMutations();
    }, 100);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(scheduleProcessing);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "disabled", "aria-disabled", "aria-hidden", "aria-label", "inert"]
    });
  }

  function stopObserver() {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(processingTimer);
    processingTimer = null;
    restoreVideoState();
  }

  function applyState(nextSettings) {
    if (location.pathname.startsWith("/embed/")) nextSettings = null;
    document.documentElement.dataset.ytAdShieldPlayerFilter = String(Boolean(
      nextSettings?.protectionEnabled && nextSettings.videoSkippingEnabled && !nextSettings.recoveryMode
    ));
    if (!nextSettings || typeof nextSettings !== "object") {
      settings = null;
      stopObserver();
      restoreCosmetics();
      document.documentElement.dataset.ytAdShieldProtection = "false";
      document.documentElement.dataset.ytAdShieldSponsored = "false";
      return;
    }
    settings = nextSettings;
    document.documentElement.dataset.ytAdShieldProtection =
      settings.protectionEnabled && !settings.recoveryMode ? "true" : "false";
    document.documentElement.dataset.ytAdShieldSponsored =
      settings.sponsoredFilteringEnabled ? "true" : "false";
    if (!settings.protectionEnabled || settings.recoveryMode) {
      stopObserver();
      restoreCosmetics();
      return;
    }
    if (!settings.sponsoredFilteringEnabled &&
        !settings.videoSkippingEnabled &&
        !settings.shortsProtectionEnabled) {
      stopObserver();
      restoreCosmetics();
      return;
    }
    startObserver();
    if (!settings.sponsoredFilteringEnabled) restoreCosmetics();
    processMutations();
  }

  function loadState() {
    // Read only settings. A filter download may keep the worker's mutation queue
    // busy for longer than it takes the player to start.
    const revision = ++settingsRevision;
    try {
      chrome.storage.local.get("ytAdShieldSettings", (stored) => {
        const error = chrome.runtime.lastError;
        if (revision !== settingsRevision) return;
        applyState(error ? null : stored?.ytAdShieldSettings);
      });
    } catch {
      // Fail closed: no cosmetic or skip changes if state cannot be verified.
      applyState(null);
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "settingsChanged") loadState();
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes.ytAdShieldSettings) return;
    settingsRevision += 1;
    applyState(changes.ytAdShieldSettings.newValue);
  });

  addEventListener("pageshow", (event) => {
    if (event.persisted || !settings) loadState();
  });
  addEventListener("yt-navigate-finish", loadState);

  loadState();
})();
