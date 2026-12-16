(() => {
  "use strict";

  const origin = location.origin;
  if (window.top !== window || location.pathname.startsWith("/embed/")) return;
  if (origin !== "https://www.youtube.com" && origin !== "https://m.youtube.com") return;

  const adFields = ["playerAds", "adPlacements", "adSlots"];
  const endpoints = new Map([
    ["/youtubei/v1/player", "player"],
    ["/youtubei/v1/get_watch", "watch API"],
    ["/youtubei/v1/next", "next"],
    ["/youtubei/v1/navigation/resolve_url", "navigation"],
    ["/youtubei/v1/resolve_url", "navigation"],
    ["/watch", "watch"],
    ["/playlist", "playlist"]
  ]);
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const initialPlayer = "ytInitialPlayerResponse";
  const setting = "data-yt-ad-shield-player-filter";

  function enabled() {
    return !location.pathname.startsWith("/embed/") &&
      document.documentElement?.getAttribute(setting) === "true";
  }

  function playerEndpoint(url) {
    if (!url || !url.startsWith(origin + "/")) return undefined;
    const target = new URL(url);
    return target.origin === origin ? endpoints.get(target.pathname) : undefined;
  }

  const diagnostic = null; // Replaced only in the diagnostic build.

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

  function filterObject(payload, path, reader, filter) {
    const shouldPrune = enabled();
    const changed = shouldPrune && filter(payload);
    diagnostic?.record(path, reader, shouldPrune, changed);
  }

  function filterResponseText(text, path, reader) {
    const shouldPrune = enabled();
    const result = shouldPrune ? filterText(text) : text;
    diagnostic?.record(path, reader, shouldPrune, result !== text);
    return result;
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
        if (playerResponse) filterObject(playerResponse, "initial object", "property read", removeAds);
        return playerResponse;
      },
      set(value) {
        if (value) filterObject(value, "initial object", "assignment", removeAds);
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
    const path = playerEndpoint(responseUrl.call(this));
    if (!path) return result;
    await settingsReady;
    filterObject(result, path, "JSON", filterResponse);
    return result;
  };
  Response.prototype.text = async function text() {
    const result = await responseText.call(this);
    const path = playerEndpoint(responseUrl.call(this));
    if (!path) return result;
    await settingsReady;
    return filterResponseText(result, path, "text");
  };

  const xhr = XMLHttpRequest.prototype;
  const xhrUrl = Object.getOwnPropertyDescriptor(xhr, "responseURL").get;
  for (const key of ["response", "responseText"]) {
    const descriptor = Object.getOwnPropertyDescriptor(xhr, key);
    Object.defineProperty(xhr, key, {
      ...descriptor,
      get() {
        const result = descriptor.get.call(this);
        if (this.readyState !== 4) return result;
        const path = playerEndpoint(xhrUrl.call(this));
        if (!path) return result;
        if (typeof result === "string") return filterResponseText(result, path, "XHR text");
        if (this.responseType === "json") filterObject(result, path, "XHR JSON", filterResponse);
        if (this.responseType === "arraybuffer" && result) diagnostic?.record(path, "XHR bytes", false, false);
        return result;
      }
    });
  }
})();
