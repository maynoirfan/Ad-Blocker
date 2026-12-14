# YT AdShield Agent Instructions

## Purpose

This repository builds a production-oriented Chrome Manifest V3 extension for YouTube only.
Follow these instructions for every change.

## Non-negotiable privacy and security rules

- Operate only on `www.youtube.com` and `m.youtube.com`.
- Restrict content scripts to top-level YouTube documents.
- Add runtime origin and top-level frame validation.
- Never use `all_urls`, `tabs`, `activeTab`, `history`, `cookies`, `webRequest`, `webNavigation`, or `declarativeNetRequestWithHostAccess`.
- Do not collect browsing history, cookies, credentials, video titles, search history, or personal information.
- Do not add analytics or transmit user activity.
- Every static, dynamic, custom, imported, or updated blocking rule must use YouTube `topDomains` and YouTube `initiatorDomains`.
- Exclude main-frame navigation from blocking rules.
- Never weaken privacy restrictions to solve an implementation problem.
- Keep the permission audit script as a release gate.

## Development requirements

- Preserve the Manifest V3, vanilla JavaScript, ES modules, and Chrome 145 minimum.
- Prefer small modules and deterministic behavior.
- Never execute downloaded filter text or dynamic code.
- Reject unsupported filter syntax, redirects, header rules, scriptlets, procedural selectors, and executable content.
- Protect the complete working filter set unless an update is fully validated.
- Maintain separate settings for protection, network filtering, skipping, cosmetic filtering, Shorts, and automatic updates.
- Keep UI assets local and use no external runtime JavaScript or CSS.
- Update documentation and tests with behavior changes.
- Do not claim live YouTube behavior has been tested unless it has.

## Validation

Before finishing a change, run the smallest relevant test and then:

- `npm run lint`
- `npm test`
- `npm run validate`
- `npm run audit:permissions`
- `npm run build`

