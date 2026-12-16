// This factory is bundled only by the explicit diagnostic build.
function startAdShieldDiagnostics({ playerEndpoint, enabled, adFields }) {
  const abort = new AbortController();
  const restore = [];
  const navigations = [];
  let current, activeAd, baseline, panel, report, interval, timeout, updateTimer;
  let navigationCount = 0;
  let navigationFinished = false;
  let observer;

  function newNavigation() {
    current = { navigation: ++navigationCount, readers: {}, adsSeen: 0, ads: [] };
    navigations.push(current);
    if (navigations.length > 4) navigations.shift();
    activeAd = null;
    baseline = null;
  }

  function record(path, reader, pruned, changed) {
    if (abort.signal.aborted || location.pathname.startsWith("/embed/")) return;
    const key = path + " / " + reader;
    const counter = current.readers[key] ??= { calls: 0, prunerRuns: 0, changed: 0 };
    counter.calls += 1;
    if (pruned) counter.prunerRuns += 1;
    if (changed) counter.changed += 1;
  }

  function hook(prototype, name, buildDescriptor) {
    const original = Object.getOwnPropertyDescriptor(prototype, name);
    if (!original?.configurable) return;
    const replacement = buildDescriptor(original);
    Object.defineProperty(prototype, name, replacement);
    restore.push(() => {
      const live = Object.getOwnPropertyDescriptor(prototype, name);
      if (live && live.value === replacement.value && live.get === replacement.get) {
        Object.defineProperty(prototype, name, original);
      }
    });
  }

  function observeReaders() {
    const response = Response.prototype;
    const url = Object.getOwnPropertyDescriptor(response, "url").get;
    for (const name of ["arrayBuffer", "bytes"]) {
      hook(response, name, original => ({
        ...original,
        value: function (...args) {
          const result = Reflect.apply(original.value, this, args);
          try {
            const path = playerEndpoint(url.call(this));
            if (path) record(path, name, false, false);
          } catch {
            // Keep the native return and error behavior for invalid receivers.
          }
          return result;
        }
      }));
    }
    const streams = new WeakMap();
    hook(response, "body", original => ({
      ...original,
      get() {
        const stream = original.get.call(this);
        const path = playerEndpoint(url.call(this));
        if (path && stream && !streams.has(stream)) {
          streams.set(stream, path);
          record(path, "stream accessed", false, false);
        }
        return stream;
      }
    }));
    hook(ReadableStream.prototype, "getReader", original => ({
      ...original,
      value: function (...args) {
        const result = Reflect.apply(original.value, this, args);
        const path = streams.get(this);
        if (path) record(path, "stream reader acquired", false, false);
        return result;
      }
    }));
  }

  function sample(event) {
    if (location.pathname.startsWith("/embed/")) {
      stop();
      return;
    }
    const player = document.getElementById("movie_player") ||
      document.querySelector(".html5-video-player:is(.ad-showing,.ad-interrupting), ytm-player:is(.ad-showing,.ad-interrupting)") ||
      document.querySelector(".html5-video-player, ytm-player");
    const video = player?.querySelector("video");
    const inAd = player?.classList.contains("ad-showing") || player?.classList.contains("ad-interrupting");
    if (!inAd) activeAd = null;
    if (inAd && !activeAd) {
      activeAd = {
        filterEnabled: enabled(),
        adFields: "unavailable",
        emptied: false, loadstart: false, sourceChanged: false, videoChanged: false,
        durationJump: false, timeJump: false
      };
      current.adsSeen += 1;
      current.ads.push(activeAd);
      if (current.ads.length > 6) current.ads.shift();
    }

    if (activeAd && activeAd.adFields !== "present") {
      try {
        const metadata = player.getPlayerResponse?.();
        if (metadata && typeof metadata === "object") {
          activeAd.adFields = adFields.some(field => Object.hasOwn(metadata, field)) ? "present" : "absent";
        }
      } catch {
        // Some player layouts do not expose readable player metadata.
      }
    }
    if (!video) return;
    // A single comparison sample is kept in this closure. None of these raw
    // values is included in the report, emitted, or written to storage.
    const next = {
      video, source: video.currentSrc, duration: video.duration,
      time: video.currentTime, rate: video.playbackRate, sampledAt: performance.now()
    };
    if (activeAd) {
      if (event?.target === video && event.type === "emptied") activeAd.emptied = true;
      if (event?.target === video && event.type === "loadstart") activeAd.loadstart = true;
      if (baseline) {
        activeAd.videoChanged ||= baseline.video !== next.video;
        activeAd.sourceChanged ||= Boolean(baseline.source && next.source && baseline.source !== next.source);
        activeAd.durationJump ||= Number.isFinite(baseline.duration) && Number.isFinite(next.duration) &&
          Math.abs(next.duration - baseline.duration) > 1;
        const elapsed = (next.sampledAt - baseline.sampledAt) / 1000;
        const step = next.time - baseline.time;
        activeAd.timeJump ||= step < -1 || step > elapsed * Math.max(1, baseline.rate) + 2;
      }
    }
    // Remember the old nonempty source through an emptied/loading transition.
    if (!next.source && baseline?.video === video) next.source = baseline.source;
    baseline = next;
  }

  function stop() {
    if (abort.signal.aborted) return;
    abort.abort();
    observer?.disconnect();
    clearInterval(interval);
    clearTimeout(timeout);
    clearTimeout(updateTimer);
    for (const undo of restore) undo();
    restore.length = 0;
    navigations.length = 0;
    current = null;
    activeAd = null;
    baseline = null;
    report?.replaceChildren();
    panel?.remove();
    report = null;
    panel = null;
  }

  function mountPanel() {
    if (abort.signal.aborted || panel || !document.body) return;
    panel = document.createElement("aside");
    panel.setAttribute("aria-label", "YT AdShield diagnostics");
    Object.assign(panel.style, {
      position: "fixed", zIndex: "2147483647", bottom: "12px", right: "12px",
      background: "#222", color: "#fff", padding: "10px", borderRadius: "6px",
      font: "14px system-ui", maxWidth: "min(600px, 90vw)"
    });
    const root = panel.attachShadow({ mode: "closed" });
    const content = document.createElement("details");
    const title = document.createElement("summary");
    title.textContent = "YT AdShield diagnostics";
    title.style.cursor = "pointer";
    const description = document.createElement("p");
    description.textContent = "Local report for this tab. Refresh to update. Stop clears all results.";
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "Refresh report";
    const clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = "Stop and clear";
    report = document.createElement("pre");
    Object.assign(report.style, { maxHeight: "45vh", overflow: "auto", whiteSpace: "pre-wrap" });
    function showReport() {
      report.textContent = JSON.stringify(navigations, null, 2);
    }
    content.addEventListener("toggle", showReport, { signal: abort.signal });
    refresh.addEventListener("click", showReport, { signal: abort.signal });
    clear.addEventListener("click", stop, { signal: abort.signal });
    content.append(title, description, refresh, clear, report);
    root.append(content);
    document.body.append(panel);
  }

  newNavigation();
  observeReaders();
  const options = { signal: abort.signal, capture: true };
  for (const type of ["emptied", "loadstart", "durationchange", "seeking"]) {
    document.addEventListener(type, sample, options);
  }
  document.addEventListener("yt-navigate-start", () => {
    // Ignore initial boot events before the first navigation finishes.
    if (navigationFinished) newNavigation();
  }, options);
  document.addEventListener("yt-navigate-finish", () => {
    navigationFinished = true;
    sample();
  }, options);
  addEventListener("pagehide", stop, options);
  document.addEventListener("DOMContentLoaded", mountPanel, options);
  mountPanel();
  observer = new MutationObserver(() => {
    if (updateTimer) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      sample();
    }, 0);
  });
  observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["class"] });
  interval = setInterval(sample, 200);
  timeout = setTimeout(stop, 15 * 60 * 1000);
  return { record };
}
