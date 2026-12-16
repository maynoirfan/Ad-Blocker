import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const profile = await fs.mkdtemp(path.join(os.tmpdir(), "yt-adshield-diagnostics-"));
const extension = path.resolve("dist", "diagnostics");
const playerData = {
  adSlots: [{ example: "fixture-ad-data" }],
  streamingData: { example: "fixture-video-data" }
};
// Open only the synthetic page's shadow root so Playwright can query the report.
const html = '<!doctype html><script>' +
  'const attach = Element.prototype.attachShadow;' +
  'Element.prototype.attachShadow = function(options) {' +
  '  return attach.call(this, this.getAttribute("aria-label") === "YT AdShield diagnostics" ? {mode:"open"} : options);' +
  '};' +
  'var ytInitialPlayerResponse = {adSlots: ["fixture-initial-ad"]};' +
  '</script><body><div id="movie_player"><video></video></div></body>';
let context;

try {
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [
      "--host-resolver-rules=MAP cdn.jsdelivr.net ~NOTFOUND",
      "--disable-extensions-except=" + extension, "--load-extension=" + extension
    ]
  });
  await context.route("https://www.youtube.com/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/youtubei/v1/navigation/resolve_url") return route.fulfill({
      json: [{ endpoint: { watchEndpoint: { unserializedPrefetchData: { playerResponse: playerData } } } }]
    });
    if (pathname === "/youtubei/v1/player" || pathname === "/youtubei/v1/browse") {
      return route.fulfill({ json: playerData });
    }
    return route.fulfill({ contentType: "text/html", body: html });
  });
  const page = await context.newPage();
  await page.goto("https://www.youtube.com/watch?v=fixture-video-id");
  await page.waitForFunction(() => document.documentElement.dataset.ytAdShieldPlayerFilter === "true");
  const returned = await page.evaluate(async () => {
    const navigation = await (await fetch("/youtubei/v1/navigation/resolve_url?fixture-query")).json();
    const arrayBuffer = await (await fetch("/youtubei/v1/player")).arrayBuffer();
    const bytes = await (await fetch("/youtubei/v1/player")).bytes();
    const response = await fetch("/youtubei/v1/player");
    const reader = response.body.getReader();
    reader.releaseLock();
    const text = await response.text();
    const unrelated = await (await fetch("/youtubei/v1/browse")).arrayBuffer();
    return {
      navigation, arrayBuffer: new TextDecoder().decode(arrayBuffer),
      bytes: new TextDecoder().decode(bytes), text,
      unrelated: new TextDecoder().decode(unrelated)
    };
  });
  assert.deepEqual(returned.navigation, [{
    endpoint: { watchEndpoint: { unserializedPrefetchData: {
      playerResponse: { streamingData: playerData.streamingData }
    } } }
  }]);
  assert.equal(returned.bytes, returned.arrayBuffer);
  assert.deepEqual(JSON.parse(returned.bytes), playerData);
  assert.deepEqual(JSON.parse(returned.text), { streamingData: playerData.streamingData });
  assert.deepEqual(returned.unrelated, returned.bytes);

  await page.evaluate(() => {
    const player = document.querySelector("#movie_player");
    const video = player.querySelector("video");
    let replacement = false;
    Object.defineProperties(video, {
      currentSrc: { get: () => replacement ? "https://www.youtube.com/fake-ad-url" : "https://www.youtube.com/fake-video-url" },
      duration: { get: () => replacement ? 10 : 200 },
      currentTime: { get: () => replacement ? 0 : 25 }
    });
    video.dispatchEvent(new Event("durationchange"));
    player.getPlayerResponse = () => ({ adPlacements: ["fixture-player-response"] });
    player.classList.add("ad-showing");
    replacement = true;
    video.dispatchEvent(new Event("emptied"));
    video.dispatchEvent(new Event("loadstart"));
  });
  await page.getByText("YT AdShield diagnostics", { exact: true }).click();
  await page.getByRole("button", { name: "Refresh report" }).click();
  const report = page.locator('[aria-label="YT AdShield diagnostics"]').locator("pre");
  const text = await report.textContent();
  const [first] = JSON.parse(text);
  assert.equal(first.readers["initial object / assignment"].calls, 1);
  assert.deepEqual(first.readers["navigation / JSON"], { calls: 1, prunerRuns: 1, changed: 1 });
  for (const reader of ["arrayBuffer", "bytes", "stream accessed", "stream reader acquired"]) {
    assert.deepEqual(first.readers["player / " + reader], { calls: 1, prunerRuns: 0, changed: 0 });
  }
  assert.equal(first.readers["player / text"].changed, 1);
  assert.equal(first.adsSeen, 1);
  assert.deepEqual(first.ads[0], {
    filterEnabled: true, adFields: "present", emptied: true, loadstart: true,
    sourceChanged: true, videoChanged: false, durationJump: true, timeJump: true
  });
  assert.doesNotMatch(text, /https?:|fixture-|fake-|browse/);

  await page.evaluate(() => {
    const player = document.querySelector("#movie_player");
    player.classList.remove("ad-showing");
    document.dispatchEvent(new Event("yt-navigate-finish"));
    document.dispatchEvent(new Event("yt-navigate-start"));
    document.dispatchEvent(new Event("yt-navigate-finish"));
    player.getPlayerResponse = () => ({ streamingData: {} });
    player.classList.add("ad-showing");
    player.querySelector("video").dispatchEvent(new Event("durationchange"));
  });
  await page.getByRole("button", { name: "Refresh report" }).click();
  const navigations = JSON.parse(await report.textContent());
  assert.equal(navigations.length, 2);
  assert.equal(navigations[1].ads[0].adFields, "absent");
  await page.getByRole("button", { name: "Stop and clear" }).click();
  assert.equal(await report.count(), 0);
  assert.deepEqual(await page.evaluate(async () => (await fetch("/youtubei/v1/player")).json()), {
    streamingData: playerData.streamingData
  });
  await page.goto("https://www.youtube.com/embed/fixture-video-id");
  assert.equal(await page.getByText("YT AdShield diagnostics", { exact: true }).count(), 0);
  console.log("Diagnostic browser fixture passed. No live ad behavior was tested.");
} finally {
  await context?.close();
  await fs.rm(profile, { recursive: true, force: true });
}
