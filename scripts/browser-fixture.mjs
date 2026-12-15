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
    if (pathname.startsWith("/youtubei/")) return route.fulfill({
      json: { playerAds: [1], adSlots: [2], adPlacements: [3], streamingData: { fixture: true } }
    });
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><script>var ytInitialPlayerResponse={adPlacements:[1],streamingData:{fixture:true}};</script><body><div id="movie_player" class="html5-video-player" style="height:180px"><video class="html5-main-video" style="width:160px;height:100px"></video></div><ytd-promoted-video-renderer id="promotion" aria-hidden="false" style="display:block;width:30px;height:30px">Promo</ytd-promoted-video-renderer></body>'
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
    return { json, text: JSON.parse(text), xhr, unrelated, initial: window.ytInitialPlayerResponse };
  });
  for (const tab of [page, await context.newPage()]) {
    if (tab !== page) await tab.goto("https://m.youtube.com/watch?v=fixture");
    await waitFor(tab, () => document.documentElement.dataset.ytAdShieldPlayerFilter === "true");
    const data = await readPlayerData(tab);
    const expected = { streamingData: { fixture: true } };
    for (const key of ["json", "text", "xhr", "initial"]) assert.deepEqual(data[key], expected);
    assert.deepEqual(data.unrelated.playerAds, [1]);
  }
  await page.evaluate(()=>{
    const player=document.querySelector("#movie_player");
    const video=player.querySelector("video");
    video.muted=false; video.playbackRate=1.25;
    window.fixtureClicks=0;
    window.churn=setInterval(()=>{player.style.width=(300+Date.now()%10)+"px";},35);
    player.classList.add("ad-showing");
    const control=document.createElement("button");
    control.className="ytp-ad-skip-button";control.textContent="Skip Ad";
    control.setAttribute("aria-disabled","true");
    control.addEventListener("click",()=>{window.fixtureClicks++;});
    player.append(control);
  });
  await waitFor(page,()=>document.querySelector("video").muted);
  assert.equal(await page.locator("video").evaluate(video => getComputedStyle(video).opacity), "1");
  await page.waitForTimeout(5000);
  assert.equal(await page.evaluate(()=>window.fixtureClicks),0);
  await page.evaluate(()=>{
    clearInterval(window.churn);
    document.querySelector("button").removeAttribute("aria-disabled");
  });
  await waitFor(page,()=>window.fixtureClicks===1 && document.querySelector("video").muted);
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>window.fixtureClicks),1);
  await waitFor(page,()=>window.fixtureClicks===2);
  await page.evaluate(()=>{
    document.querySelector("button").hidden=true;
    document.querySelector("#movie_player").classList.remove("ad-showing");
  });
  await waitFor(page,()=>!document.querySelector("video").muted &&
    getComputedStyle(document.querySelector("video")).opacity==="1");
  await page.evaluate(()=>{
    document.querySelector("#movie_player").classList.add("ad-interrupting");
    document.querySelector("button").hidden=false;
  });
  await waitFor(page,()=>window.fixtureClicks===3 && document.querySelector("video").muted);
  assert.equal(await page.evaluate(()=>document.querySelector("video").playbackRate),1.25);
  const recovered=await send("saveSettings",{recoveryMode:true});
  assert.equal(recovered.ok,true,recovered.error);
  await waitFor(page,()=>document.documentElement.dataset.ytAdShieldProtection==="false" &&
    !document.querySelector("video").muted && document.getElementById("promotion").getAttribute("aria-hidden")==="false");
  assert.deepEqual((await readPlayerData(page)).json.playerAds, [1]);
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
