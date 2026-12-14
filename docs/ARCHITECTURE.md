# Architecture

## Components

- `src/background/service-worker.js`: lifecycle, alarms, messaging, and update coordination
- `src/background/filter-manager.js`: download validation and DNR application
- `src/shared/rule-engine.js`: deterministic rule creation and scope enforcement
- `src/shared/filter-import.js`: supported filter syntax parsing
- `src/content/content-script.js`: top-frame YouTube detection and cosmetic/skipping behavior
- `src/popup`: extension status and controls
- `src/settings`: advanced controls and transfer/recovery tools

## Network rules

Dynamic rules use YouTube `topDomains` and `initiatorDomains`. Rules are deduplicated, validated, quota checked, and replaced atomically. Static starter rules are packaged locally and main-frame navigation is excluded.

## Update flow

1. Download fixed HTTPS source with timeout and credentials omitted.
2. Enforce size and format limits.
3. Parse only approved syntax.
4. Reject protected domains and unsupported constructs.
5. Hash and deduplicate the result.
6. Validate the complete ruleset.
7. Atomically replace dynamic rules.
8. Preserve last-known-good data on every failure.

## State and privacy

Chrome Storage holds settings, timestamps, and aggregate counters. No network activity or page content is transmitted.
