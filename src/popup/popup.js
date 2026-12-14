const ids = [
  "protectionEnabled", "networkFilteringEnabled", "videoSkippingEnabled",
  "sponsoredFilteringEnabled", "shortsProtectionEnabled", "automaticUpdatesEnabled"
];

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(response);
    });
  });
}

function formatDate(timestamp) {
  if (!timestamp) return "Never";
  return new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(timestamp);
}

async function load() {
  const response = await send({ type: "getState", surface: "popup" });
  if (!response?.ok) return;
  const state = response.result;
  for (const id of ids) document.getElementById(id).checked = Boolean(state.settings[id]);
  document.getElementById("skippedAds").textContent = state.stats.skippedAds;
  document.getElementById("hiddenAds").textContent = state.stats.hiddenAds;
  document.getElementById("activeRuleCount").textContent = state.activeRuleCount;
  document.getElementById("lastUpdate").textContent = formatDate(state.lastSuccessfulUpdate);
  document.getElementById("updateStatus").textContent = state.lastUpdateError || (state.lastSuccessfulUpdate ? "Filters are up to date" : "Bundled rules ready");
  const status = document.getElementById("statusText");
  status.classList.toggle("off", !state.settings.protectionEnabled);
  status.innerHTML = `<span></span>${state.settings.protectionEnabled ? "Protection active" : "Protection paused"}`;
  document.getElementById("version").textContent = `v${chrome.runtime.getManifest().version}`;
}

async function saveSettings() {
  const patch = {};
  for (const id of ids) patch[id] = document.getElementById(id).checked;
  await send({ type: "saveSettings", surface: "popup", settings: patch });
  await load();
}

for (const id of ids) document.getElementById(id).addEventListener("change", saveSettings);

document.getElementById("checkUpdates").addEventListener("click", async () => {
  const button = document.getElementById("checkUpdates");
  button.disabled = true;
  button.textContent = "Checking...";
  const response = await send({ type: "checkUpdates", surface: "popup" });
  document.getElementById("updateStatus").textContent = response?.ok
    ? (response.result.unchanged ? "No updates available" : "Filters updated")
    : `Update failed: ${response?.error || "Unknown error"}`;
  button.disabled = false;
  button.textContent = "Check for Updates";
  await load();
});

document.getElementById("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("resetStats").addEventListener("click", async () => {
  await send({ type: "resetStatistics", surface: "popup" });
  await load();
});

load();
