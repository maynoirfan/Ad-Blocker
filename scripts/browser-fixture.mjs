import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

// All page content is synthetic and intercepted. Never sign in or record browsing activity.
const extensionPath = path.resolve("dist", "extension");
const profile = await fs.mkdtemp(path.join(os.tmpdir(), "yt-adshield-fixture-"));
let context;
async function waitFor(page, expression) {
  await page.waitForFunction(expression, undefined, { timeout: 30000 });
}
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  await context.route(/^https:\/\/(www|m)\.youtube\.com\//, route => {
    const { pathname } = new URL(route.request().url());
    const playerResponse = { adSlots: [{ countdown: 10 }], streamingData: { fixture: true } };
    if (pathname === "/youtubei/v1/get_watch") {
      return route.fulfill({ json: [{ playerResponse }, { playerResponse }, { unrelated: { adSlots: [4] } }] });
    }
    if (pathname === "/youtubei/v1/navigation/resolve_url") {
      return route.fulfill({ json: { endpoint: { watchEndpoint: { unserializedPrefetchData: { playerResponse } } } } });
    }
    if (pathname === "/playlist" || (pathname === "/watch" && !route.request().isNavigationRequest())) {
      return route.fulfill({ body: ")]}'\n" + JSON.stringify({ playerResponse }) });
    }
    if (pathname.startsWith("/youtubei/")) return route.fulfill({
      json: { playerAds: [1], adSlots: [2], adPlacements: [3], streamingData: { fixture: true } }
    });
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><script>var ytInitialPlayerResponse={adPlacements:[1],streamingData:{fixture:true}};window.earlyPlayer=ytInitialPlayerResponse;</script><body><div id="movie_player" class="html5-video-player" style="height:180px"><video class="html5-main-video" style="width:160px;height:100px"></video></div><ytd-promoted-video-renderer id="promotion" aria-hidden="false" style="display:block;width:30px;height:30px">Promo</ytd-promoted-video-renderer></body>'
    });
  });
  await context.route("https://unrelated.example/**", route => route.fulfill({
    contentType:"text/html", body:'<!doctype html><body>Unrelated<iframe src="https://www.youtube.com/embed/test" width="200" height="150"></iframe></body>'
  }));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).hostname;
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/src/settings/settings.html`);
  const send = (type, settings={}) => options.evaluate(async ({type,settings}) =>
    chrome.runtime.sendMessage({type,surface:"settings",settings}), {type,settings});
  // A failed remote filter download must not prevent tests of local behavior.
  const initialized = await send("saveSettings", {automaticUpdatesEnabled:false});
  assert.equal(initialized.ok,true, initialized.error);
  assert.equal((await send("getState")).result.settings.automaticUpdatesEnabled, false);

  const page = await context.newPage();
  await page.goto("https://www.youtube.com/watch?v=fixture");
  await waitFor(page,()=>document.documentElement.dataset.ytAdShieldProtection==="true" &&
    document.getElementById("promotion").dataset.ytAdShieldHidden==="true");
  const readPlayerData = tab => tab.evaluate(async () => {
    const url = "/youtubei/v1/player?fixture=true";
    const json = await (await fetch(url)).json();
    const text = await (await fetch(url)).text();
    const unrelated = await (await fetch("/youtubei/v1/browse")).json();
    const xhr = await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("GET", url);
      request.responseType = "json";
      request.onload = () => resolve(request.response);
      request.onerror = reject;
      request.send();
    });
    return { json, text: JSON.parse(text), xhr, unrelated, initial: window.earlyPlayer };
  });
  const readNavigation = tab => tab.evaluate(async () => {
    const watch = await (await fetch("/youtubei/v1/get_watch?fixture=1")).json();
    const prefetched = await (await fetch("/youtubei/v1/navigation/resolve_url?fixture=1")).json();
    const playlist = await (await fetch("/playlist?list=fixture")).text();
    const xhr = await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("GET", "/watch?v=fixture");
      request.onload = () => resolve(request.responseText);
      request.onerror = reject;
      request.send();
    });
    return {
      countdown: watch[0].playerResponse.adSlots?.[0]?.countdown ?? 0,
      prefetchCountdown: prefetched.endpoint.watchEndpoint.unserializedPrefetchData.playerResponse.adSlots?.[0]?.countdown ?? 0,
      watch, playlist, xhr,
      prefetched: prefetched.endpoint.watchEndpoint.unserializedPrefetchData.playerResponse
    };
  });
  for (const tab of [page, await context.newPage()]) {
    if (tab !== page) await tab.goto("https://m.youtube.com/watch?v=fixture");
    await waitFor(tab, () => document.documentElement.dataset.ytAdShieldPlayerFilter === "true");
    const data = await readPlayerData(tab);
    const expected = { streamingData: { fixture: true } };
    for (const key of ["json", "text", "xhr", "initial"]) assert.deepEqual(data[key], expected);
    assert.deepEqual(data.unrelated.playerAds, [1]);
    const navigation = await readNavigation(tab);
    assert.equal(navigation.prefetchCountdown, 0);
    assert.equal(navigation.countdown, 0);
    assert.deepEqual(navigation.watch, [
      { playerResponse: expected }, { playerResponse: expected }, { unrelated: { adSlots: [4] } }
    ]);
    assert.deepEqual(navigation.prefetched, expected);
    assert.equal(navigation.playlist, ")]}'\n" + JSON.stringify({ playerResponse: expected }));
    assert.equal(navigation.xhr, navigation.playlist);
    if (tab !== page) await tab.close();
  }
  assert.equal((await send("saveSettings", { videoSkippingEnabled: false })).ok, true);
  await waitFor(page, () => document.documentElement.dataset.ytAdShieldPlayerFilter === "false");
  assert.equal((await readNavigation(page)).countdown, 10);
  assert.equal((await readNavigation(page)).prefetchCountdown, 10);
  assert.equal((await send("saveSettings", { videoSkippingEnabled: true })).ok, true);
  await waitFor(page, () => document.documentElement.dataset.ytAdShieldPlayerFilter === "true");
  assert.equal((await readNavigation(page)).countdown, 0);
  await page.evaluate(()=>{
    const player=document.querySelector("#movie_player");
    const video=player.querySelector("video");
    video.muted=false; video.playbackRate=1.25;
    window.fixtureClicks=[];
    window.otherPlayerClicks=0;
    const otherPlayer = document.createElement("div");
    otherPlayer.className = "html5-video-player";
    const otherSkip = document.createElement("button");
    otherSkip.className = "ytp-skip-ad-button";
    otherSkip.textContent = "Skip Ad";
    otherSkip.addEventListener("click", () => window.otherPlayerClicks++);
    otherPlayer.append(otherSkip);
    player.before(otherPlayer);
    window.churn=setInterval(()=>{player.style.width=(300+Date.now()%10)+"px";},35);
    player.classList.add("ad-showing");
    const control=document.createElement("button");
    control.className="ytp-ad-skip-button";control.textContent="Skip Ad";
    control.setAttribute("aria-disabled","true");
    control.addEventListener("click", () => {
      window.fixtureClicks.push(performance.now());
      // The first click is ignored. The second ends the ad in the page itself,
      // so a slow test runner cannot accidentally leave the button enabled.
      if (window.fixtureClicks.length === 2) {
        control.hidden = true;
        player.classList.remove("ad-showing");
      }
      if (window.fixtureClicks.length === 3) control.hidden = true;
    });
    const overlay = document.createElement("div");
    overlay.className = "ytp-ad-module";
    overlay.append(control);
    player.after(overlay);
  });
  await waitFor(page,()=>document.querySelector("video").muted);
  assert.equal(await page.locator("video").evaluate(video => getComputedStyle(video).opacity), "1");
  await page.waitForTimeout(5000);
  assert.equal(await page.evaluate(()=>window.fixtureClicks.length),0);
  assert.equal(await page.evaluate(()=>window.otherPlayerClicks),0);
  await page.evaluate(()=>{
    clearInterval(window.churn);
    document.querySelector(".ytp-skip-ad-button").parentElement.remove();
    document.querySelector("button").removeAttribute("aria-disabled");
  });
  await waitFor(page,()=>window.fixtureClicks.length===2 && !document.querySelector("video").muted &&
    getComputedStyle(document.querySelector("video")).opacity==="1");
  const [first, retry] = await page.evaluate(() => window.fixtureClicks);
  assert.ok(retry - first >= 800, "Skip retried too quickly");
  await page.evaluate(()=>{
    document.querySelector("#movie_player").classList.add("ad-interrupting");
    document.querySelector("button").hidden=false;
  });
  await waitFor(page,()=>window.fixtureClicks.length===3 && document.querySelector("video").muted);
  assert.equal(await page.evaluate(()=>document.querySelector("video").playbackRate),1.25);
  const recovered=await send("saveSettings",{recoveryMode:true});
  assert.equal(recovered.ok,true,recovered.error);
  await waitFor(page,()=>document.documentElement.dataset.ytAdShieldProtection==="false" &&
    !document.querySelector("video").muted && document.getElementById("promotion").getAttribute("aria-hidden")==="false");
  assert.deepEqual((await readPlayerData(page)).json.playerAds, [1]);
  assert.equal((await readNavigation(page)).countdown, 10);
  await page.evaluate(()=>document.body.append(document.createElement("ytd-promoted-video-renderer")));
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>document.querySelectorAll('[data-yt-ad-shield-hidden="true"]').length),0);

  // Top-level unrelated page and embedded YouTube frame are both out of DOM scope.
  assert.equal((await send("saveSettings",{recoveryMode:false})).ok,true);
  const unrelated=await context.newPage();
  await unrelated.goto("https://unrelated.example/");
  const iframe=await unrelated.waitForEvent("framenavigated",{predicate:frame=>frame.url().includes("/embed/test"),timeout:3000}).catch(()=>unrelated.frames().find(frame=>frame.url().includes("/embed/test")));
  assert.ok(iframe,"YouTube iframe fixture did not load");
  await iframe.waitForLoadState("domcontentloaded");
  await unrelated.waitForTimeout(300);
  assert.equal(await unrelated.evaluate(()=>document.documentElement.dataset.ytAdShieldLoaded),undefined);
  assert.equal(await iframe.evaluate(()=>document.documentElement.dataset.ytAdShieldLoaded),undefined);
  console.log("Browser fixture checks passed (synthetic pages; no live playback verified).");
} finally {
  await context?.close();
  await fs.rm(profile,{recursive:true,force:true});
}
