# YT AdShield Development Plan

## Status

- [x] Phase 1: Research and documentation
- [x] Phase 2: Manifest V3 and privacy configuration
- [x] Phase 3: Network filtering engine and bundled rules
- [x] Phase 4: GitHub update system and recovery
- [x] Phase 5: Detection, skipping, and cosmetic filtering
- [x] Phase 6: Playback protection
- [x] Phase 7: Popup, settings, and icons
- [x] Phase 8: Settings and local statistics
- [x] Phase 9: Tests, audits, and packaging
- [x] Phase 10: Automated final validation and release package

## Phase 1: Research and documentation

1. Confirm Manifest V3 APIs and Chrome 145 capabilities.
2. Confirm approved filter-source file paths and licenses.
3. Create architecture, privacy, testing, and maintenance documentation.
4. Define a restricted permission and host-access baseline.

## Phase 2: Manifest V3 and privacy configuration

1. Create manifest and service worker entry points.
2. Add only required permissions: storage, alarms, scripting, and declarativeNetRequest.
3. Restrict content scripts and hosts to YouTube top-level pages.
4. Implement runtime origin and top-frame guards.
5. Add permission audit enforcement.

## Phase 3: Network filtering engine

1. Centralize protected domains and YouTube initiator domains.
2. Implement deterministic rule IDs and domain validation.
3. Convert only reviewed domain and safe URL patterns.
4. Add deduplication, dynamic-static coordination, quota checks, and atomic replacement.
5. Bundle starter rules that work offline.

## Phase 4: Update system

1. Implement fixed HTTPS GitHub endpoints and 4-hour alarms.
2. Enforce timeout, size, format, SHA-256, and parser validation.
3. Preserve the last-known-good ruleset across failures.
4. Support manual import and rollback.
5. Keep updates independent from protection enablement.

## Phase 5: YouTube page behavior

1. Add a debounced YouTube-only content script.
2. Implement multiple local ad-state detection strategies.
3. Implement verified Skip Ad control activation.
4. Centralize cosmetic selectors and immediate reversal.
5. Prevent duplicate observers, clicks, and initialization.

## Phase 6: Playback protection

1. Preserve normal controls and player behavior.
2. Avoid polling and never alter playback state.
3. Add recovery mode with immediate filtering disablement.
4. Ensure navigation and SPA updates do not break resources.

## Phase 7: User interface

1. Build a 350px popup with accessible controls.
2. Build settings for sources, custom domains, exclusions, imports, diagnostics, and privacy.
3. Package local icons and assets.
4. Keep UI responsive and independent of external dependencies.

## Phase 8: Local data

1. Define default settings and storage migration.
2. Store only settings, timestamps, aggregate counters, and local diagnostics.
3. Add reset, export, import, and rollback actions.
4. Never invent network block counters.

## Phase 9: Testing and packaging

1. Add parser, engine, update, detection, skipping, and storage unit tests.
2. Add synthetic DNR, frame, and permission integration tests where supported.
3. Add lint, validation, permission audit, build, package, and release workflows.
4. Verify `dist/YT-AdShield-v<manifest-version>.zip` contains `manifest.json` at the root.

## Phase 10: Acceptance

1. Load the unpacked extension locally.
2. Verify YouTube-only script and DNR scope.
3. Verify protection disablement and recovery.
4. Verify failed updates retain working rules.
5. Run the complete test and packaging suite.
6. Document every feature that remains untested or unsupported.
