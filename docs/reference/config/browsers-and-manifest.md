---
title: Browsers and manifest
description: browsers, manifestVersion, manifest, and convertManifest.
---

# Browsers and manifest

## `browsers`

Type: `BrowserTarget[] | Partial<Record<BrowserTarget, object>>`

Default: `['chrome']`

Valid targets are `chrome`, `chromium`, `edge`, `firefox`, `opera`, and `naver`,
in that order. `all` is CLI-only and is rejected in config.

Array form:

```ts
export default defineConfig({
  browsers: ['chrome', 'chromium', 'edge', 'firefox', 'opera', 'naver'],
});
```

Object form supplies per-browser manifest overrides:

```ts
export default defineConfig({
  browsers: {
    chrome: {
      manifest_version: 3,
      minimum_chrome_version: '120',
      locales: ['en', 'bn', 'hi'],
    },
    firefox: {
      manifest_version: 2,
      browser_specific_settings: {
        gecko: { id: 'my-extension@example.com' },
      },
    },
    opera: { manifest_version: 3, locales: ['en', 'ko', 'ja'] },
    naver: { manifest_version: 3, locales: ['en', 'ko'] },
  },
});
```

Opera and Naver Whale are Chromium-family, MV3-only targets. An MV2 override for
either is rejected with `ADDONOVA_CONFIG_MANIFEST`.

Overrides may also be nested under `manifest`:

```ts
export default defineConfig({
  browsers: {
    chrome: { manifest: { minimum_chrome_version: '120' } },
  },
});
```

A `define` inside a browser entry is a build-time define for that target, not a
manifest field. It overrides the top-level `define` for that target.

```ts
export default defineConfig({
  define: { __DEV__: 'false' },
  browsers: {
    chrome: { define: { __DEV__: 'true' } },
    firefox: {},
  },
});
```

See [`define`](build-and-output.md#define) for value and precedence rules.

`locales` is a per-browser config field (not copied into manifest overrides).
Type: `string[]`. Default: omitted (include all available locales). When set,
Addonova includes only those locales for that browser's output and manifest
locale validation. Filtering is independent per browser, invalid/empty values are
rejected during config resolution, and missing requested locales produce
`ADDONOVA_LOCALES_MISSING`.

## `manifestVersion`

Type: `2 | 3`

Default: the selected target's default (MV3 for all public targets).

A validated top-level default applied to targets that do not specify a more
specific manifest version:

```ts
export default defineConfig({
  browsers: ['chrome', 'firefox', 'opera', 'naver'],
  manifestVersion: 3,
});
```

Precedence, from highest to lowest:

1. CLI `--manifest-version`
2. Per-browser `manifest_version` override
3. Top-level `manifestVersion`
4. `manifest.manifest_version` hint
5. Target default

## `manifest`

Type: `Record<string, unknown> | ((context: ManifestContext) => Record<string, unknown>)`

Default: `{}`

Base manifest merged into every target.

```ts
export default defineConfig({
  manifest: {
    name: 'My Extension',
    version: '1.0.0',
    description: 'A focused extension.',
    permissions: ['storage', 'tabs'],
    action: { default_title: 'Open' },
  },
});
```

Function form:

```ts
export default defineConfig({
  manifest: ({ browser, manifestVersion, mode, command }) => ({
    name: `My Extension (${browser})`,
    version: '1.0.0',
    description: `${mode} MV${manifestVersion} build from ${command}`,
  }),
});
```

Manifest functions require a TypeScript or JavaScript config file.

## `ManifestContext`

| Field | Type | Description |
| --- | --- | --- |
| `browser` | BrowserTarget | Current target. |
| `manifestVersion` | 2 or 3 | Current manifest version. |
| `mode` | `development` or `production` | Build mode. |
| `command` | CommandName | Command being run. |

## `convertManifest`

Type: `boolean` - default `true`.

Converts MV3-first fields to MV2 and back per target. Set to `false` for strict,
no-conversion output. Unsupported fields are preserved and diagnosed either way.

```ts
export default defineConfig({
  convertManifest: false,
});
```

## `icons`

Type: `{ convertSvg?: boolean; sizes?: number[] }`

Default: `{ convertSvg: true, sizes: [32, 48, 64, 128] }`

Rasterizes SVG icons referenced by the manifest into PNGs during `build` and
`dev`, so browsers that do not render SVG extension icons still get a full icon
set. The source SVG is copied to the output unchanged.

```ts
export default defineConfig({
  icons: {
    convertSvg: true,
    sizes: [32, 48, 64, 128],
  },
});
```

- A string reference such as `"icons/icon.svg"` expands to every configured
  size (`icons/icon-32.png`, `icons/icon-48.png`, ...).
- A sized dictionary entry such as `{ "48": "icons/icon.svg" }` produces
  `icons/icon-48.png` for that key only.
- `action`/`browser_action`/`page_action` `default_icon` and `theme_icons`
  entries are rewritten the same way.
- Set `convertSvg: false` to leave SVG references untouched.
- Supported markup covers `rect`, `circle`, `ellipse`, `line`, `polyline`,
  `polygon`, `path`, `g`, `defs`, `use`, `clipPath`, linear/radial gradients,
  transforms, and the common fill/stroke attributes. Unsupported elements
  (`text`, `image`, `filter`, `mask`, `pattern`, `foreignObject`, `<style>`)
  are skipped with a warning.

## Defaults

- `name` and `version` fall back to `package.json`.
- Prerelease versions are sanitized and preserved in `version_name`.
- Icons matching `icon-<size>.(png|svg)` are discovered from `public/` and
  `public/icons/`.
- A bare `icon.svg` or `icon.png` is used as the base icon when no sized icons
  are present.
- `icon-light-*` and `icon-dark-*` pairs become `theme_icons`.
- Prefer PNG for manifest icons. Some browsers do not render SVG extension
  icons, so bundled templates either ship pre-rendered `icon-16.png` through
  `icon-128.png` or a single SVG source that is rasterized at build time.
