---
title: Browser targets
description: Build output and manifest behavior for all six supported browser targets.
---

# Browser targets

The public targets are `chrome`, `chromium`, `edge`, `firefox`, `opera`, and
`naver`, in that order. `all` is a CLI-only expansion to those six targets and is
not a config value or target type.

| Target | Default | MV2 | MV3 | Notes |
| --- | --- | --- | --- | --- |
| `chrome` | MV3 | deprecated | supported | Chrome Web Store |
| `chromium` | MV3 | deprecated | supported | Chromium distributions |
| `edge` | MV3 | deprecated | supported | Microsoft Edge Add-ons |
| `firefox` | MV3 | supported | supported | `browser_specific_settings`, `sidebar_action` |
| `opera` | MV3 | unsupported | supported | Chromium family, MV3 only |
| `naver` | MV3 | unsupported | supported | Naver Whale, Chromium family, MV3 only |

Requesting MV2 for Opera or Naver Whale fails with `ADDONOVA_CONFIG_MANIFEST`.
There is no Safari target.

## Output layout

```text
dist/
├── chrome/
├── chromium/
├── edge/
├── firefox/
├── opera/
└── naver/
```

Building one browser for both manifest versions uses suffixed directories:

```text
dist/
├── chrome-mv2/
└── chrome-mv3/
```

Files from different targets are never mixed. Bundling runs with bounded
concurrency, but reports and finalization follow configured target order.

## Selecting targets

```bash
npx addonova build --browser chrome --browser firefox
npx addonova build --browser all
```

```ts
export default defineConfig({
  browsers: ['chrome', 'firefox', 'opera', 'naver'],
  manifestVersion: 3,
});
```

The first browser is used by `info` when a manifest name or version is needed.

## Per-browser manifest overrides

```ts
export default defineConfig({
  browsers: {
    chrome: {
      manifest_version: 3,
      locales: ['en', 'bn', 'hi'],
    },
    firefox: {
      manifest_version: 2,
      browser_specific_settings: {
        gecko: { id: 'my-extension@example.com' },
      },
    },
    opera: {
      manifest_version: 3,
      locales: ['en', 'ko', 'ja'],
      description: 'Opera build',
    },
    naver: {
      manifest_version: 3,
      locales: ['en', 'ko'],
      description: 'Naver Whale build',
    },
  },
});
```

Overrides can also be nested under `manifest`:

```ts
export default defineConfig({
  browsers: {
    chrome: {
      manifest: {
        minimum_chrome_version: '120',
      },
    },
  },
});
```

Nested manifest fields are deep-merged. Manifest version precedence is CLI
`--manifest-version`, per-browser `manifest_version`, top-level
`manifestVersion`, a manifest hint, then the target default.

`locales` is a per-browser build/validation filter (not a manifest field). When
omitted, all available locales are included. When specified, only the selected
locales are included for that browser, and missing requested locales are
reported as errors.

## Manifest functions

Manifest functions receive the target context:

```ts
import { defineConfig } from 'addonova';

export default defineConfig({
  manifest: ({ browser, manifestVersion, mode }) => ({
    name: `My Extension (${browser})`,
    version: '1.0.0',
    description: `${mode} build for MV${manifestVersion}`,
  }),
});
```

The context is `{ browser, manifestVersion, mode, command }`. Function manifests
require a TypeScript or JavaScript config file; JSON configuration cannot hold
functions.

## Target-specific fields

Firefox is the only target that accepts `browser_specific_settings` and
`sidebar_action` without a compatibility warning. Fields that are unsupported
for a target produce `ADDONOVA_MANIFEST_TARGET_FIELD`. Opera and Naver Whale use
the Chromium launcher adapter and `chromiumArgs`/`chromiumProfile` settings.

Next: [Development workflow](development-workflow.md).
