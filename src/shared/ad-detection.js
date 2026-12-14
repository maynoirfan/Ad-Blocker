export function detectAdState(documentRef) {
  if (!documentRef || typeof documentRef.querySelector !== "function") return false;
  const selectors = [
    ".ad-showing",
    ".ad-interrupting",
    ".ytp-ad-player-overlay",
    "ytd-player .ytp-ad-module",
    "ytm-player .ytp-ad-player-overlay"
  ];
  return selectors.some((selector) => Boolean(documentRef.querySelector(selector)));
}

export function findVerifiedSkipControls(documentRef, seen = new WeakSet()) {
  if (!documentRef || typeof documentRef.querySelectorAll !== "function") return [];
  const selectors = [
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    ".ytp-skip-ad-button"
  ];
  const controls = [];
  for (const selector of selectors) {
    for (const control of documentRef.querySelectorAll(selector)) {
      if (seen.has(control)) continue;
      const rect = typeof control.getBoundingClientRect === "function" ? control.getBoundingClientRect() : null;
      const visible = rect ? rect.width > 0 && rect.height > 0 : true;
      const inAdInterface = Boolean(
        control.closest?.(".ytp-ad-player-overlay") ||
        control.closest?.(".ytp-ad-module") ||
        control.closest?.(".video-ads") ||
        control.classList?.contains("ytp-ad-skip-button") ||
        control.classList?.contains("ytp-ad-skip-button-modern") ||
        control.classList?.contains("ytp-skip-ad-button")
      );
      if (visible && !control.disabled && inAdInterface) controls.push(control);
    }
  }
  return controls;
}
