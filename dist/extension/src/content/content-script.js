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
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button-container button",
    ".ytp-skip-ad button",
    "button.ytp-ad-overlay-close-button",
    ".ytp-ad-player-overlay-skip-or-preview button"
  ];
  const adStateSelectors = [
    ".ad-showing",
    ".ad-interrupting",
    ".ytp-ad-player-overlay",
    ".ytp-ad-player-overlay-layout",
    "ytd-player .ytp-ad-module",
    "ytm-player .ytp-ad-player-overlay"
  ];

  let settings = null;
  let observer = null;
  let debounceTimer = null;
  let navTimer = null;
  let adPollTimer = null;
  let mutedVideo = null;
  let savedMuteState = null;
  const hiddenElements = new Map();
  let adHandledForCurrentState = false;
  let clickedControls = new WeakSet();
  let lastLocation = location.href;

  function isVisible(element) {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.visibility !== "hidden" &&
      style.display !== "none" &&
      rect.width > 0 &&
      rect.height > 0 &&
      !element.disabled;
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

  function belongsToAdInterface(control) {
    if (!control) return false;
    return Boolean(
      control.closest(".ytp-ad-player-overlay") ||
      control.closest(".ytp-ad-player-overlay-layout") ||
      control.closest(".ytp-ad-player-overlay-skip-or-preview") ||
      control.closest(".ytp-ad-skip-button-container") ||
      control.closest(".ytp-skip-ad") ||
      control.closest(".ytp-ad-module") ||
      control.closest(".video-ads") ||
      control.classList.contains("ytp-ad-skip-button") ||
      control.classList.contains("ytp-ad-skip-button-modern") ||
      control.classList.contains("ytp-skip-ad-button") ||
      control.classList.contains("ytp-ad-overlay-close-button")
    );
  }

  function triggerSkipControl(control) {
    const eventInit = { bubbles: true, cancelable: true, view: window };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      control.dispatchEvent(new MouseEvent(type, eventInit));
    }
    control.click();
  }

  function getActivePlayerVideo() {
    return document.querySelector(
      "#movie_player video.html5-main-video, .html5-video-player.ad-showing video, ytm-player video"
    );
  }

  function restoreMute() {
    if (mutedVideo && savedMuteState !== null) mutedVideo.muted = savedMuteState;
    mutedVideo = null;
    savedMuteState = null;
  }

  function restoreVideoState() {
    if (adPollTimer) {
      clearInterval(adPollTimer);
      adPollTimer = null;
    }
    adHandledForCurrentState = false;
    clickedControls = new WeakSet();
    restoreMute();
  }

  function skipAvailableAds() {
    if (!settings?.protectionEnabled || settings.recoveryMode || !settings.videoSkippingEnabled) {
      restoreVideoState();
      return;
    }
    const adStateActive = adStateSelectors.some((selector) => {
      const element = document.querySelector(selector);
      return Boolean(element && isVisible(element));
    });
    if (!adStateActive) {
      restoreVideoState();
      return;
    }

    if (!adPollTimer) {
      adPollTimer = setInterval(skipAvailableAds, 250);
    }

    for (const selector of skipSelectors) {
      for (const control of document.querySelectorAll(selector)) {
        if (clickedControls.has(control) || !isVisible(control) || !belongsToAdInterface(control)) continue;
        clickedControls.add(control);
        triggerSkipControl(control);
        if (!adHandledForCurrentState) {
          adHandledForCurrentState = true;
          sendMessage({ type: "recordSkip", surface: "content" });
        }
      }
    }

    const player = document.querySelector("#movie_player, .html5-video-player");
    const isVideoAdPlaying = Boolean(
      player?.classList.contains("ad-showing") || player?.classList.contains("ad-interrupting")
    );
    const video = getActivePlayerVideo();
    // Do not seek or change playbackRate: the player can reuse its video
    // element for regular content before the ad-state classes update.
    if (mutedVideo && (mutedVideo !== video || !isVideoAdPlaying)) restoreMute();
    if (isVideoAdPlaying && video && !mutedVideo) {
      mutedVideo = video;
      savedMuteState = video.muted;
      video.muted = true;
    }
  }

  function processMutations() {
    if (!settings?.protectionEnabled || settings.recoveryMode) return;
    hideCosmetics();
    skipAvailableAds();
  }

  function scheduleProcessing() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(processMutations, 180);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(scheduleProcessing);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "disabled"]
    });
  }

  function stopObserver() {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    clearTimeout(navTimer);
    navTimer = null;
    restoreVideoState();
  }

  function applyState(nextSettings) {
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
    try {
      chrome.runtime.sendMessage({ type: "getState", surface: "content" }, (response) => {
        if (chrome.runtime.lastError || !response?.ok) { applyState(null); return; }
        applyState(response.result.settings);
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
    applyState(changes.ytAdShieldSettings.newValue);
  });

  addEventListener("pageshow", loadState);
  addEventListener("yt-navigate-finish", () => {
    clearTimeout(navTimer);
    navTimer = setTimeout(() => {
      if (location.href !== lastLocation) {
        lastLocation = location.href;
        loadState();
      }
    }, 120);
  });

  loadState();
})();
