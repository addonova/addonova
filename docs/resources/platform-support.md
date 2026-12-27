---
title: Platform support
description: Supported Node.js, operating systems, browsers, and manifest versions.
---

# Platform support

## Node.js

| Requirement | Value |
| --- | --- |
| Minimum | Node.js 20.19.0 |
| Module type | ESM package |

## Operating systems

| Command | Windows | macOS | Linux |
| --- | --- | --- | --- |
| `build`, `validate`, `pack`, `zip`, `analyze` | Yes | Yes | Yes |
| `clean` | Yes | Yes | Yes |
| `dev` browser launch | Yes | Yes | Yes |
| `doctor` binary discovery | Yes | Yes | Yes |

`clean` is especially important on Windows because the native Guchho service can
hold output files open.

## Browsers

| Target | Default manifest | Supported versions | Notes |
| --- | --- | --- | --- |
| `chrome` | 3 | 2, 3 | MV2 deprecated |
| `chromium` | 3 | 2, 3 | MV2 deprecated |
| `edge` | 3 | 2, 3 | MV2 deprecated |
| `firefox` | 3 | 2, 3 | Supports `browser_specific_settings` and `sidebar_action` |
| `opera` | 3 | 3 | Chromium family, MV3 only |
| `naver` | 3 | 3 | Naver Whale, Chromium family, MV3 only |

`--browser all` is CLI-only and expands to these six targets.

## Feature matrix

| Feature | Chrome | Chromium | Edge | Firefox | Opera | Naver Whale |
| --- | --- | --- | --- | --- | --- | --- |
| MV2 build | Yes | Yes | Yes | Yes | No | No |
| MV3 build | Yes | Yes | Yes | Yes | Yes | Yes |
| Side panel | Yes | Yes | Yes | Via sidebar | Yes | Yes |
| `browser_specific_settings` | No | No | No | Yes | No | No |
| Launcher reload via CDP | Yes | Yes | Yes | No | Yes | Yes |
| Launcher reload via WebDriver BiDi | No | No | No | Yes | No | No |

## Launcher requirements

- Chromium targets (including Opera and Naver Whale) use CDP
  `Extensions.loadUnpacked` over `--remote-debugging-pipe`. Older builds fall
  back to `--load-extension`, where reloads restart the browser.
- Firefox reloads use WebDriver BiDi `webExtension.install` and require a recent
  Firefox release with extension installation support.
- Browser binaries are discovered from common install paths, `PATH`, or
  `webExt.binaries`. Extra launcher targets (`brave`, `arc`, `dia`, Chrome/Edge
  Beta/Canary/Dev, Firefox Nightly/Developer Edition, and `zen`) are detected
  too, and a missing target falls back to another browser of the same family with
  an `ADDONOVA_BROWSER_FALLBACK` warning.
- Opera and Naver Whale use `chromiumArgs` and `chromiumProfile` settings.

## Related

- [Browser targets](../guide/browser-targets.md)
- [webExt configuration](../reference/config/web-ext.md)
- [Limitations](../guide/limitations.md)
