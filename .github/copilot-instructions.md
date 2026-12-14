# Copilot Instructions

Apply the repository rules in `AGENTS.md` before any implementation change.

## Privacy baseline

- YouTube top-level documents only: `www.youtube.com` and `m.youtube.com`.
- Top-frame validation is mandatory.
- Embedded YouTube players must not be modified.
- No unrelated-domain host permissions or content script matches.
- No prohibited permissions.
- No browsing data collection or external user-data transmission.
- Every network rule must set YouTube `initiatorDomains` and YouTube `topDomains`.
- Main-frame requests must not be blocked.

## Engineering baseline

- Chrome Manifest V3; minimum Chrome 145.
- Vanilla JavaScript ES modules, local HTML/CSS/assets only.
- DeclarativeNetRequest, Storage, Alarms, MutationObserver.
- Fixed sources, validation, timeout, size limits, SHA-256, rollback, and last-known-good data.
- Deterministic rules, deduplication, protected-domain enforcement, and quota handling.
- Complete implementations, focused tests, and no essential TODOs.

