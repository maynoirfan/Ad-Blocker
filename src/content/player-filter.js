(() => {
  "use strict";

  const origin = location.origin;
  if (window.top !== window || location.pathname.startsWith("/embed/")) return;
  if (origin !== "https://www.youtube.com" && origin !== "https://m.youtube.com") return;

  const adFields = ["playerAds", "adPlacements", "adSlots"];
  const endpoints = new Set([
    "/youtubei/v1/player", "/youtubei/v1/get_watch", "/youtubei/v1/next",
    "/youtubei/v1/resolve_url", "/watch", "/playlist"
  ]);
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const initialPlayer = "ytInitialPlayerResponse";
  const setting = "data-yt-ad-shield-player-filter";

  function enabled() {
    return !location.pathname.startsWith("/embed/") &&
      document.documentElement?.getAttribute(setting) === "true";
  }

  function isPlayerEndpoint(url) {
    if (!url || !url.startsWith(origin + "/")) return false;
    const target = new URL(url);
    return target.origin === origin && endpoints.has(target.pathname);
  }

  function removeAds(player) {
    if (!player || typeof player !== "object") return false;
    let changed = false;
    for (const field of adFields) {
      if (Object.hasOwn(player, field) && Reflect.deleteProperty(player, field)) changed = true;
    }
    return changed;
  }

  function filterEntry(payload) {
    const changed = removeAds(payload);
    const nested = removeAds(payload?.playerResponse);
    const prefetched = removeAds(payload?.endpoint?.watchEndpoint?.unserializedPrefetchData?.playerResponse);
    return changed || nested || prefetched;
  }

  function filterResponse(payload) {
    if (!Array.isArray(payload)) return filterEntry(payload);
    let changed = false;
    for (const entry of payload) {
      if (filterEntry(entry)) changed = true;
    }
    return changed;
  }

  function filterText(text) {
    if (!adFields.some(field => text.includes(field))) return text;
    try {
      // Some navigation responses start with an anti-XSSI line.
      const prefix = text.match(/^\)\]\}'\r?\n/)?.[0] || "";
      const payload = parse(text.slice(prefix.length));
      return filterResponse(payload) ? prefix + stringify(payload) : text;
    } catch {
      return text;
    }
  }

  // The initial watch page can provide player data before making any API request.
  const existing = Object.getOwnPropertyDescriptor(window, initialPlayer);
  if (!existing || (existing.configurable && existing.writable)) {
    let playerResponse = existing?.value;
    Object.defineProperty(window, initialPlayer, {
      configurable: true,
      enumerable: true,
      get() {
        if (enabled()) removeAds(playerResponse);
        return playerResponse;
      },
      set(value) {
        if (enabled()) removeAds(value);
        playerResponse = value;
      }
    });
  }

  // Inline code can retain the initial object before local settings arrive.
  // Clean that same object as soon as the isolated script confirms protection.
  const settingsReady = new Promise(resolve => {
    const observer = new MutationObserver(checkSettings);
    // Bound the wait for fetch consumers even if extension startup fails.
    const timeout = setTimeout(resolve, 250);
    function checkSettings() {
      if (!document.documentElement?.hasAttribute(setting)) return;
      observer.disconnect();
      clearTimeout(timeout);
      resolve();
      if (enabled()) removeAds(window[initialPlayer]);
    }
    observer.observe(document.documentElement, { attributes: true, attributeFilter: [setting] });
    checkSettings();
  });

  // Leave fetch, request options, status, headers and the raw body stream alone.
  const responseUrl = Object.getOwnPropertyDescriptor(Response.prototype, "url").get;
  const responseJson = Response.prototype.json;
  const responseText = Response.prototype.text;
  Response.prototype.json = async function json() {
    const result = await responseJson.call(this);
    if (!isPlayerEndpoint(responseUrl.call(this))) return result;
    await settingsReady;
    if (enabled()) filterResponse(result);
    return result;
  };
  Response.prototype.text = async function text() {
    const result = await responseText.call(this);
    if (!isPlayerEndpoint(responseUrl.call(this))) return result;
    await settingsReady;
    return enabled() ? filterText(result) : result;
  };

  const xhr = XMLHttpRequest.prototype;
  const xhrUrl = Object.getOwnPropertyDescriptor(xhr, "responseURL").get;
  for (const key of ["response", "responseText"]) {
    const descriptor = Object.getOwnPropertyDescriptor(xhr, key);
    Object.defineProperty(xhr, key, {
      ...descriptor,
      get() {
        const result = descriptor.get.call(this);
        if (this.readyState !== 4 || !enabled() || !isPlayerEndpoint(xhrUrl.call(this))) return result;
        if (typeof result === "string") return filterText(result);
        if (this.responseType === "json") filterResponse(result);
        return result;
      }
    });
  }
})();
