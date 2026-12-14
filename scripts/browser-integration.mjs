import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const root = process.cwd();
const extensionPath = path.join(root, "dist", "extension");
const screenshotDir = path.join(root, "test-results", "browser");
await fs.mkdir(screenshotDir, { recursive: true });

const server = http.createServer((request, response) => {
  response.setHeader("Content-Type", "text/html");
  const html = request.url?.startsWith("/embed")
    ? '<!doctype html><title>Synthetic Embed</title><iframe src="https://www.youtube.com/embed/aZiBmzHQTIk" title="YouTube"></iframe>'
    : '<!doctype html><title>Synthetic Unrelated Page</title><body><h1>Unrelated synthetic page</h1></body>';
  response.end(html);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), "yt-adshield-playwright-"));
let context;
const results = {};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function workerEval(expression) {
  const worker = context.serviceWorkers()[0];
  assert(worker, "Extension service worker was not registered");
  return worker.evaluate(expression);
}

async function sendFromWorker(message) {
  return workerEval(async (message) => {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(response);
        }
      });
    });
  }, message);
}

try {
  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`
    ]
  });

  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
  await worker.waitForLoadState?.("domcontentloaded").catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 750));

  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  assert(manifest.manifest_version === 3, "Manifest V3 was not active");
  assert(manifest.version === "1.0.0", "Unexpected extension version");
  assert(manifest.name === "YT AdShield", "Unexpected extension name");
  assert(!manifest.host_permissions?.length, "Host permissions must remain absent");
  results.installation = {
    name: manifest.name,
    manifestVersion: manifest.manifest_version,
    version: manifest.version,
    permissions: manifest.permissions,
    hostPermissions: manifest.host_permissions || []
  };

  const initialization = await workerEval(async () => {
    const manifest = chrome.runtime.getManifest();
    const storage = await chrome.storage.local.get([
      "ytAdShieldSettings",
      "ytAdShieldStats",
      "lastKnownGoodRules",
      "lastSuccessfulUpdate",
      "lastUpdateAttempt",
      "lastUpdateError",
      "lastKnownGoodHash"
    ]);
    const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
    let enabledRulesets = [];
    try {
      enabledRulesets = await chrome.declarativeNetRequest.getEnabledRulesets();
    } catch {}
    let staticRuleCount = null;
    try {
      staticRuleCount = await chrome.declarativeNetRequest.getAvailableStaticRuleCount();
    } catch {}
    return { manifest, storage, dynamicRules, enabledRulesets, staticRuleCount };
  });
  assert(initialization.storage.ytAdShieldSettings, "Settings were not initialized");
  assert(initialization.storage.ytAdShieldStats, "Statistics were not initialized");
  results.initialization = {
    settingsInitialized: Boolean(initialization.storage.ytAdShieldSettings),
    statisticsInitialized: Boolean(initialization.storage.ytAdShieldStats),
    enabledRulesets: initialization.enabledRulesets,
    dynamicRuleCount: initialization.dynamicRules.length,
    availableStaticRuleCount: initialization.staticRuleCount
  };

  let updateResult = null;
  const matchCases = await workerEval(async () => {
    const api = chrome.declarativeNetRequest;
    if (!api.testMatchOutcome) return { supported: false };
    const test = (details) => api.testMatchOutcome(details);
    const youtubeRequest = await test({
      url: "https://doubleclick.net/test.js",
      initiator: "https://www.youtube.com/",
      topUrl: "https://www.youtube.com/watch?v=test",
      type: "xmlhttprequest",
      method: "get"
    });
    const mobileYoutubeRequest = await test({
      url: "https://doubleclick.net/test.js",
      initiator: "https://m.youtube.com/",
      topUrl: "https://m.youtube.com/watch?v=test",
      type: "xmlhttprequest",
      method: "get"
    });
    const unrelatedRequest = await test({
      url: "https://doubleclick.net/test.js",
      initiator: "https://example.com/",
      topUrl: "https://example.com/",
      type: "xmlhttprequest",
      method: "get"
    });
    const embeddedRequest = await test({
      url: "https://doubleclick.net/test.js",
      initiator: "https://example.com/",
      topUrl: "https://example.com/iframe",
      type: "sub_frame",
      method: "get"
    });
    const mainFrameRequest = await test({
      url: "https://doubleclick.net/test.js",
      initiator: "https://www.youtube.com/",
      topUrl: "https://www.youtube.com/watch?v=test",
      type: "main_frame",
      method: "get"
    });
    const playbackRequest = await test({
      url: "https://r1---sn-test.googlevideo.com/videoplayback",
      initiator: "https://www.youtube.com/",
      topUrl: "https://www.youtube.com/watch?v=test",
      type: "media",
      method: "get"
    });
    return {
      supported: true,
      youtubeRequest,
      mobileYoutubeRequest,
      unrelatedRequest,
      embeddedRequest,
      mainFrameRequest,
      playbackRequest
    };
  });
  results.networkMatching = matchCases;
  if (matchCases.supported) {
    console.log("network match outcomes:", JSON.stringify(matchCases, null, 2));
    assert(
      matchCases.youtubeRequest.matchedRules?.some((rule) =>
        rule.rulesetId === "yt_adshield_static" && rule.ruleId === 100001),
      "YouTube advertising request was not blocked"
    );
    assert(
      matchCases.mobileYoutubeRequest.matchedRules?.some((rule) =>
        rule.rulesetId === "yt_adshield_static" && rule.ruleId === 100001),
      "Mobile YouTube advertising request was not blocked"
    );
    assert(
      !matchCases.unrelatedRequest.matchedRules?.length,
      "Unrelated website advertising request was blocked"
    );
    assert(
      !matchCases.embeddedRequest.matchedRules?.length,
      "Embedded YouTube context was incorrectly blocked"
    );
    assert(
      !matchCases.mainFrameRequest.matchedRules?.length,
      "Main-frame navigation was blocked"
    );
  }

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 350, height: 520 });
  await popup.goto(`chrome-extension://${worker.url().split("/")[2]}/src/popup/popup.html`);
  await popup.waitForLoadState("domcontentloaded");
  await popup.screenshot({ path: path.join(screenshotDir, "popup.png"), fullPage: true });
  results.popupAccessible = await popup.title();
  await workerEval(async () => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const state = await chrome.storage.local.get(["updateInProgressAt"]);
      if (!state.updateInProgressAt) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  });
  try {
    updateResult = await popup.evaluate(() => new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { type: "checkUpdates", surface: "popup" },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        }
      );
    }));
  } catch (error) {
    updateResult = { ok: false, error: error.message };
  }
  results.update = updateResult;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const postUpdate = await workerEval(async () => {
    const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
    const storage = await chrome.storage.local.get([
      "lastKnownGoodRules",
      "lastSuccessfulUpdate",
      "lastUpdateAttempt",
      "lastUpdateError",
      "lastKnownGoodHash",
      "lastUpdateSource"
    ]);
    return { dynamicRules, storage };
  });
  results.postUpdate = {
    dynamicRuleCount: postUpdate.dynamicRules.length,
    lastSuccessfulUpdate: postUpdate.storage.lastSuccessfulUpdate || null,
    lastUpdateAttempt: postUpdate.storage.lastUpdateAttempt || null,
    lastUpdateError: postUpdate.storage.lastUpdateError || "",
    lastUpdateSource: postUpdate.storage.lastUpdateSource || "",
    lastKnownGoodRuleCount: postUpdate.storage.lastKnownGoodRules?.length || 0,
    sha256Present: /^([a-f0-9]{64})$/.test(postUpdate.storage.lastKnownGoodHash || "")
  };
  assert(updateResult?.result?.ok === true, "Automatic/manual update did not complete successfully");
  assert(postUpdate.dynamicRules.length === 5000, "Dynamic rule quota did not install 5,000 validated rules");
  assert(
    /^([a-f0-9]{64})$/.test(postUpdate.storage.lastKnownGoodHash || ""),
    "Filter SHA-256 checksum was not persisted"
  );
  assert(postUpdate.storage.lastSuccessfulUpdate, "Successful update timestamp was not persisted");

  const settings = await context.newPage();
  await settings.setViewportSize({ width: 1100, height: 800 });
  await settings.goto(`chrome-extension://${worker.url().split("/")[2]}/src/settings/settings.html`);
  await settings.waitForLoadState("domcontentloaded");
  await settings.screenshot({ path: path.join(screenshotDir, "settings.png"), fullPage: true });
  results.settingsAccessible = await settings.title();

  const unrelated = await context.newPage();
  await unrelated.goto(`http://127.0.0.1:${port}/example`);
  await unrelated.waitForTimeout(500);
  await unrelated.screenshot({ path: path.join(screenshotDir, "unrelated-page.png"), fullPage: true });
  results.unrelatedPage = await unrelated.title();

  const youtube = await context.newPage();
  await youtube.setViewportSize({ width: 1280, height: 720 });
  await youtube.goto("https://www.youtube.com/watch?v=aZiBmzHQTIk&list=RDaZiBmzHQTIk&start_radio=1", {
    waitUntil: "domcontentloaded",
    timeout: 30000
  }).catch(() => {});
  await youtube.waitForTimeout(3000);
  const youtubeBefore = await youtube.evaluate(() => {
    const element = document.createElement("ytd-promoted-video-renderer");
    element.id = "yt-adshield-synthetic-promoted-placement";
    document.body.appendChild(element);
    return {
      topFrame: window.top === window,
      href: location.href,
      title: document.title
    };
  });
  const youtubeMarker = await youtube.evaluate(() =>
    document.documentElement.dataset.ytAdShieldLoaded === "true"
  );
  await youtube.waitForTimeout(1500);
  const youtubeSynthetic = await youtube.evaluate(() => {
    const element = document.getElementById("yt-adshield-synthetic-promoted-placement");
    return {
      present: Boolean(element),
      hidden: element?.dataset?.ytAdShieldHidden === "true",
      ariaHidden: element?.getAttribute("aria-hidden") === "true",
      protection: document.documentElement.dataset.ytAdShieldProtection,
      sponsored: document.documentElement.dataset.ytAdShieldSponsored
    };
  });
  await youtube.screenshot({ path: path.join(screenshotDir, "youtube-live.png"), fullPage: false });
  await youtube.evaluate(() => document.getElementById("yt-adshield-synthetic-promoted-placement")?.remove());
  await youtube.evaluate(() => {
    window.__ytAdShieldSyntheticSkipClicks = 0;
    const adState = document.createElement("div");
    adState.className = "ad-showing";
    adState.id = "yt-adshield-synthetic-ad-state";
    const player = document.createElement("ytd-player");
    const module = document.createElement("div");
    module.className = "ytp-ad-module";
    const button = document.createElement("button");
    button.className = "ytp-ad-skip-button";
    button.id = "yt-adshield-synthetic-skip";
    button.textContent = "Skip Ad";
    module.appendChild(button);
    player.appendChild(module);
    adState.appendChild(player);
    document.documentElement.appendChild(adState);
    document.getElementById("yt-adshield-synthetic-skip")
      ?.addEventListener("click", () => { window.__ytAdShieldSyntheticSkipClicks += 1; });
  });
  await youtube.waitForTimeout(700);
  const youtubeSkip = await youtube.evaluate(() => {
    const button = document.getElementById("yt-adshield-synthetic-skip");
    if (!button) return { present: false, visible: false };
    const rect = button.getBoundingClientRect();
    return {
      present: true,
      visible: rect.width > 0 && rect.height > 0,
      disabled: Boolean(button.disabled),
      clickCount: window.__ytAdShieldSyntheticSkipClicks || 0
    };
  });
  await youtube.evaluate(() => {
    document.getElementById("yt-adshield-synthetic-ad-state")?.remove();
  });
  results.youtubeLive = {
    topFrame: youtubeBefore.topFrame,
    href: youtubeBefore.href,
    title: youtubeBefore.title,
    contentScriptLoaded: youtubeMarker,
    syntheticPromotionPresent: youtubeSynthetic.present,
    protectionState: youtubeSynthetic.protection,
    sponsoredState: youtubeSynthetic.sponsored,
    syntheticPromotionHidden: youtubeSynthetic.hidden,
    syntheticPromotionAriaHidden: youtubeSynthetic.ariaHidden,
    syntheticSkipControlPresent: youtubeSkip.present,
    syntheticSkipControlVisible: youtubeSkip.visible,
    syntheticSkipClickCount: youtubeSkip.clickCount || 0
  };
  console.log("synthetic YouTube controls:", JSON.stringify(results.youtubeLive, null, 2));
  assert(results.youtubeLive.contentScriptLoaded, "YouTube top-frame content script was not injected");
  assert(results.youtubeLive.syntheticPromotionHidden, "Synthetic promoted placement was not hidden");
  assert(results.youtubeLive.syntheticPromotionAriaHidden, "Synthetic promoted placement was not marked aria-hidden");
  assert(results.youtubeLive.syntheticSkipClickCount === 1, "Verified Skip Ad control was not activated exactly once");

  const failureSnapshot = await workerEval(async () => {
    const before = await chrome.storage.local.get([
      "lastKnownGoodRules",
      "lastKnownGoodHash"
    ]);
    return {
      ruleCount: before.lastKnownGoodRules?.length || 0,
      hash: before.lastKnownGoodHash || ""
    };
  });
  const importFailure = await sendFromWorker({
    type: "importManualFilter",
    surface: "settings",
    text: "",
    sourceType: "hagezi-domains"
  });
  const failureAfter = await workerEval(async () => {
    const after = await chrome.storage.local.get([
      "lastKnownGoodRules",
      "lastKnownGoodHash"
    ]);
    return {
      ruleCount: after.lastKnownGoodRules?.length || 0,
      hash: after.lastKnownGoodHash || ""
    };
  });
  assert(!importFailure?.ok, "Empty manual filter import unexpectedly succeeded");
  assert(
    failureAfter.ruleCount === failureSnapshot.ruleCount &&
    failureAfter.hash === failureSnapshot.hash,
    "Failed filter import changed last-known-good data"
  );
  results.rollback = {
    emptyImportRejected: true,
    ruleCountBefore: failureSnapshot.ruleCount,
    ruleCountAfter: failureAfter.ruleCount,
    hashPreserved: failureAfter.hash === failureSnapshot.hash
  };

  await fs.writeFile(
    path.join(screenshotDir, "browser-results.json"),
    JSON.stringify(results, null, 2)
  );
  console.log(JSON.stringify(results, null, 2));
} finally {
  await context?.close();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(profileDir, { recursive: true, force: true });
}
