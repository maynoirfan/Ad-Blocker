# Changelog

## 1.0.6

- Add a separate diagnostic build that records player response coverage and coarse ad playback changes in the page's memory.
- Provide a diagnostic ZIP alongside the regular extension ZIP.

## 1.0.5

- Filter prefetched player ads on YouTube's `/youtubei/v1/navigation/resolve_url` endpoint.

## 1.0.4

- Load saved settings independently of filter downloads and clean up player data received during startup.
- Filter ad slots in watch, playlist and prefetched player responses, including batched responses.
- Find Skip controls in sibling ad overlays and ignore controls in other players.
- Stop retaining the page URL during navigation and limit detailed status messages to the popup and settings page.

## 1.0.3

- Remove known ad fields from YouTube player data locally before playback when Video ad skipping is enabled.
- Remove the black-screen fallback. If an ad reaches the player, mute it and use Skip when available.

## 1.0.2

- Check for Skip during continuous player updates, retry ignored clicks and hide and mute detected video ads while waiting.

## 1.0.1

- Reserve dynamic rule capacity for custom domains and exclusions; exclusions also override static block rules in YouTube scope.
- Validate generated rules strictly, restore static and dynamic state on failure, serialize service-worker mutations, and validate settings before saving.
- Restore mute on the affected video, remove forced seek/speed changes, cancel recovery timers and correct UI status.
- Correct embedded-frame tests, add a deterministic browser fixture, use manifest-driven ZIP names and gate release artifacts on tests.

## 1.0.0

- Initial release of YT AdShield
- Manifest V3 YouTube-only content and DNR scope
- Bundled and dynamically validated filter rules
- Fixed HTTPS HaGeZi Light update source
- Verified Skip Ad detection and cosmetic filtering
- Popup and settings UI
- Permission audit and automated validation
- Installable unpacked build and release ZIP
