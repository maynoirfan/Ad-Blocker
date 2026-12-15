(() => {
  "use strict";

  const origin = location.origin;
  if (window.top !== window || location.pathname.startsWith("/embed/")) return;
  if (origin !== "https://www.youtube.com" && origin !== "https://m.youtube.com") return;

  const adFields = ["playerAds", "adPlacements", "adSlots"];
  const endpoints = new Set(["/youtubei/v1/player", "/youtubei/v1/next", "/youtubei/v1/resolve_url"]);
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const initialPlayer = "ytInitialPlayerResponse";

  function enabled() {
    return !location.pathname.startsWith("/embed/") &&
      document.documentElement?.getAttribute("data-yt-ad-shield-player-filter") === "true";
  }

  function isPlayerEndpoint(url) {
    if (!url || !enabled()) return false;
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

  function filterResponse(payload) {
    const changed = removeAds(payload);
    const nested = removeAds(payload?.playerResponse);
    const prefetched = removeAds(payload?.endpoint?.watchEndpoint?.unserializedPrefetchData?.playerResponse);
    return changed || nested || prefetched;
  }

  function filterText(text) {
    try {
      const payload = parse(text);
      return filterResponse(payload) ? stringify(payload) : text;
    } catch {
      return text;
    }
  }

  // The initial watch page can provide player data before making any API request.
  if (!Object.hasOwn(window, initialPlayer)) {
    let playerResponse;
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

  // Leave fetch, request options, status, headers and the raw body stream alone.
  const responseUrl = Object.getOwnPropertyDescriptor(Response.prototype, "url").get;
  const responseJson = Response.prototype.json;
  const responseText = Response.prototype.text;
  Response.prototype.json = async function json() {
    const result = await responseJson.call(this);
    if (isPlayerEndpoint(responseUrl.call(this))) filterResponse(result);
    return result;
  };
  Response.prototype.text = async function text() {
    const result = await responseText.call(this);
    return isPlayerEndpoint(responseUrl.call(this)) ? filterText(result) : result;
  };

  const xhr = XMLHttpRequest.prototype;
  const xhrUrl = Object.getOwnPropertyDescriptor(xhr, "responseURL").get;
  for (const key of ["response", "responseText"]) {
    const descriptor = Object.getOwnPropertyDescriptor(xhr, key);
    Object.defineProperty(xhr, key, {
      ...descriptor,
      get() {
        const result = descriptor.get.call(this);
        if (this.readyState !== 4 || !isPlayerEndpoint(xhrUrl.call(this))) return result;
        if (typeof result === "string") return filterText(result);
        if (this.responseType === "json") filterResponse(result);
        return result;
      }
    });
  }
})();
