# YT AdShield Release Security and QA Audit

Audit date: 2026-12-15

## Summary

The independent security review found no confirmed security vulnerabilities. A follow-up implementation and QA audit found and fixed release defects involving live settings propagation, dynamic rule ID ranges, hidden-ad statistics, domain exclusions, dependency exposure, and the update-source endpoint.

## Confirmed fixes

| Area | Finding | Resolution |
|---|---|---|
| Filter updates | Last-known-good storage could be replaced before DNR validation completed | Candidate rules are staged only after compilation, applied through DNR, and rolled back on failure |
| Update concurrency | In-memory update lock did not survive service-worker restarts | Added a bounded persistent update lease and in-memory lock |
| Dynamic quota | Static-rule quota API was used for dynamic rules | Dynamic rules are limited to 5,000 and deduplicated/ID validated before replacement |
| Rule IDs | Custom domains could share or collide with downloaded-rule ID ranges | Custom rules use an isolated 500000-699999 ID range |
| Domain exclusions | Exclusions only protected custom domains | Exclusions now remove matching downloaded and custom dynamic rules |
| Live toggles | Saving settings did not update already-open content scripts | Added storage change listening for immediate local toggle propagation |
| Observer CPU | Observer stayed active if no relevant feature was enabled | Observer stops when protection or all relevant page features are disabled |
| Statistics | Hidden placements were counted as one batch instead of placement count | Hidden placement count is validated and recorded in one bounded message |
| Settings import | Import omitted recovery and theme settings | Import now validates and restores supported recovery/theme fields |
| Update source | The original raw GitHub HaGeZi path returned 404 | Source changed to the verified jsDelivr HaGeZi wildcard Light-only domains file |
| Build dependencies | ZIP packaging added 87 transitive packages with audit findings | Removed Archiver and implemented dependency-free deterministic ZIP packaging |

## Privacy and scope review

- No unrelated host permissions are declared.
- Prohibited permissions such as tabs, activeTab, history, cookies, webRequest, webNavigation, scripting, and declarativeNetRequestWithHostAccess are absent.
- Content scripts match only `www.youtube.com` and `m.youtube.com`.
- Top-frame validation is enforced before page behavior starts.
- Embedded YouTube players are outside the top-frame guard and excluded with manifest embed globs.
- Static and dynamic network rules use YouTube top/initiator domains and exclude `main_frame`.
- Filter text is never executed; unsupported filter syntax is rejected.
- Downloaded text is size limited and validated as domains or explicitly supported EasyList domain syntax.
- No analytics, browsing history, credentials, video titles, search terms, or cookie access is implemented.

## Chrome Manifest V3 review

- Minimum Chrome version is 145.
- Storage and alarms are used within the manifest permissions.
- DeclarativeNetRequest static and dynamic APIs are used without host access permission.
- The service worker uses persistent settings and recreates its four-hour alarm on startup.
- The content script uses a debounced MutationObserver and stops observation when protection is disabled or no relevant feature is enabled.
- Main-frame navigation is not included in static rules.

## Chrome Web Store policy review

No prohibited behavior or remote executable code was identified. Distribution of upstream filter data remains subject to attribution and GPL-3.0 requirements documented in THIRD_PARTY_LICENSES.md.

The extension requests the DNR permission, but no browsing or host access permissions. The DNR permission warning is expected for content-blocking extensions.

## Unresolved or not browser-verified

- Live YouTube layout behavior was not verified in this environment.
- Server-side and unskippable advertisements cannot be guaranteed removable.
- Cosmetic selectors may require maintenance after YouTube UI changes.
- The browser page automation attempt could not open YouTube in the available environment.
- HaGeZi source response format and CORS behavior should receive one live browser/update check before store submission.

## Completed features

- YouTube-only Manifest V3 configuration
- Static starter network rules
- Dynamic filter compilation and recovery
- Manual filter import
- Popup and settings UI
- Local aggregate counters
- Settings export/import
- Recovery mode and last-known-good restoration
- Permission, scope, lint, unit, validation, build, and package gates
- Dependency-free release ZIP packaging
