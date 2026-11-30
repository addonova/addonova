---
title: Build for multiple browsers
description: Configure Chrome, Chromium, Edge, Firefox, Opera, and Naver Whale targets.
---

# Build for multiple browsers

## Configure targets

```ts
import { defineConfig } from 'addonova';

export default defineConfig({
  browsers: ['chrome', 'firefox', 'opera', 'naver'],
  manifestVersion: 3,
  manifest: {
    name: 'My Extension',
    version: '1.0.0',
    permissions: ['storage', 'tabs'],
  },
});
```

```bash
addonova build
addonova build --browser all
```

`--browser all` is CLI-only and expands to all six public targets: `chrome`,
`chromium`, `edge`, `firefox`, `opera`, and `naver`.

```text
dist/
├── chrome/
├── firefox/
├── opera/
└── naver/
```

Bundling uses bounded parallelism with isolated plugins, while finalization and
reports follow the configured target order.

## Per-browser manifest fields

```ts
export default defineConfig({
  browsers: {
    chrome: {
      minimum_chrome_version: '120',
    },
    edge: {
      minimum_chrome_version: '120',
    },
    firefox: {
      browser_specific_settings: {
        gecko: {
          id: 'my-extension@example.com',
          strict_min_version: '120.0',
        },
      },
    },
    opera: { manifest_version: 3 },
    naver: { manifest_version: 3 },
  },
});
```

Nested overrides are deep-merged with the base manifest.

## Restrict an entrypoint

```ts
export default defineConfig({
  entrypoints: {
    popup: { input: 'src/popup/index.html', include: ['chrome', 'edge', 'opera'] },
    sidebar: { input: 'src/sidebar/index.html', include: ['firefox'] },
    whalePage: { input: 'src/whale/index.html', include: ['naver'] },
  },
});
```

## Manifest versions

All targets default to MV3. Top-level `manifestVersion` is a validated default;
CLI `--manifest-version` and per-browser overrides take precedence. Force MV2
for a command that supports it:

```bash
addonova build --browser firefox --manifest-version 2
```

Opera and Naver Whale are Chromium-family, MV3-only targets. MV2 for either is
rejected with `ADDONOVA_CONFIG_MANIFEST`.

## Validate every target

```bash
addonova validate
addonova validate --browser all
addonova analyze --browser chrome --browser firefox
```

## Development

```bash
addonova dev --browser chrome --browser firefox
addonova dev --browser all
```

Each target receives its own output directory, browser process, and reload loop.
Opera and Naver Whale use the Chromium launcher adapter.

## Package per target

```bash
addonova build
addonova pack
```

With multiple targets, leave `pack.outFile` unset; Addonova derives a name per
target. Add `--sources` to include Firefox source archives.

## Gotchas

- `side_panel` is Chromium-family; Firefox uses `sidebar_action`.
- Firefox extension IDs belong in `browser_specific_settings.gecko.id`.
- MV2 is deprecated for Chrome, Chromium, and Edge and unsupported for Opera
  and Naver Whale.
- Unsupported fields are preserved and diagnosed rather than silently removed.
