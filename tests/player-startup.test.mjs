import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src/content/player-filter.js", import.meta.url), "utf8");

function startPlayer() {
  const window = {};
  window.top = window;
  const location = { origin: "https://www.youtube.com", pathname: "/watch" };
  let state;
  let notify;
  const documentElement = {
    hasAttribute: () => state !== undefined,
    getAttribute: () => state
  };
  class Response {
    constructor(url) { this.endpoint = url; }
    get url() { return this.endpoint; }
    async json() { return { adSlots: [1], streamingData: {} }; }
  }
  class XMLHttpRequest {
    get responseURL() { return ""; }
    get response() { return null; }
    get responseText() { return ""; }
  }
  class MutationObserver {
    constructor(callback) { notify = callback; }
    observe() {}
    disconnect() { notify = undefined; }
  }
  vm.runInNewContext(source, {
    document: { documentElement }, location, window, Response, XMLHttpRequest,
    URL, MutationObserver, setTimeout, clearTimeout
  });
  window.ytInitialPlayerResponse = { adPlacements: [1], streamingData: {} };
  return {
    earlyReference: window.ytInitialPlayerResponse,
    response: new Response(location.origin + "/youtubei/v1/player"),
    unrelated: new Response("https://example.org/youtubei/v1/player"),
    finishStartup(enabled) {
      state = String(enabled);
      notify?.();
    }
  };
}

test("early player references and pending responses follow the first verified setting", async () => {
  for (const enabled of [true, false]) {
    const page = startPlayer();
    const incoming = page.response.json();
    // Let the native response reader complete before settings become available.
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(page.earlyReference.adPlacements, [1]);
    page.finishStartup(enabled);
    assert.deepEqual(page.earlyReference.adPlacements, enabled ? undefined : [1]);
    assert.deepEqual((await incoming).adSlots, enabled ? undefined : [1]);
    assert.deepEqual(page.earlyReference.streamingData, {});
    assert.deepEqual((await page.unrelated.json()).adSlots, [1]);
  }
});
