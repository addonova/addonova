---
title: Release notes
description: Changes by Addonova version.
---

# Release notes

| Version | Date | Highlights |
| --- | --- | --- |
| [1.3.1](v1.3.1.md) | 2026-12-30 | Audit false-positive fixes for `no-insecure-http` namespace URIs and `no-missing-timer-cleanup`. |
| [1.3.0](v1.3.0.md) | 2026-12-30 | `addonova audit` static analysis, TypeScript runtime dependency, `@addonova/browser ^0.4.1`. |
| [1.2.5](v1.2.5.md) | 2026-12-27 | Per-browser locale filtering, dependency updates, Node.js 20.19.0 minimum. |
| [1.2.4](v1.2.4.md) | 2026-12-06 | Windows Naver Whale detection fix. |
| [1.2.1](v1.2.1.md) | 2026-12-03 | Init git DEP0190 fix, Windows Opera detection fix. |
| [1.2.0](v1.2.0.md) | 2026-12-03 | Interactive init prompts, Vue/Svelte templates, loader config, Firefox launch fixes. |
| [1.1.1](v1.1.1.md) | 2026-12-03 | Build-time defines, Firefox MV3 background scripts and side panels, safer SVG icon handling. |
| [1.1.0](v1.1.0.md) | 2026-12-01 | Six browser targets, `manifestVersion` validation, bundle-mode defines, parallel builds, comment removal. |
| [1.0.6](v1.0.6.md) | 2026-11-10 | Browser API modes, bundle-mode mapping, richer build summaries. |

The repository `CHANGELOG.md` is the source of truth. Pages here summarize
notable changes for documentation readers.

## Upgrade checklist

1. Read the version page.
2. Run `npm install`.
3. Run `addonova doctor`.
4. Run `addonova validate`.
5. Run `addonova build` and test each target.
