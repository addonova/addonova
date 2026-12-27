---
title: Config API
description: defineConfig and configuration types.
---

# Config API

## `defineConfig`

```ts
function defineConfig<T extends AddonovaUserConfig>(config: T): T;
```

Identity helper that preserves the literal type for editor completion.

```ts
import { defineConfig } from 'addonova';

export default defineConfig({
  browsers: ['chrome', 'firefox', 'opera', 'naver'],
  manifestVersion: 3,
  manifest: { name: 'My Extension', version: '1.0.0' },
});
```

Use the default export in `addonova.config.*`.

## Exported types

| Type | Description |
| --- | --- |
| `AddonovaUserConfig` | Object accepted by `defineConfig`, including `define`. |
| `AddonovaBrowserApiConfig` | `{ mode, package, define }` object form. |
| `AddonovaPackConfig` | `pack` options. |
| `AddonovaSourcesPackConfig` | Firefox sources archive options. |
| `BrowserConfigInput` | Per-target browser config (manifest overrides plus `manifest_version`, `manifest`, `define`, `locales`). |
| `BrowserOverridesInput` | Per-target browser config map. |
| `ConfigOverrides` | Runtime overrides used by integrations. |
| `EntrypointConfigInput` | Object entrypoint with `input`, filters, and type. |
| `EntrypointsInput` | String, string array, or object map. |
| `ManifestContext` | Context passed to a manifest function. |
| `ManifestInput` | Static manifest or function. |
| `ResolvedBrowser` | Normalized target, manifest version, effective defines, and optional locale filter. |
| `ResolvedBrowserApiConfig` | Normalized browser API settings. |
| `ResolvedConfig` | Fully resolved configuration. |
| `ResolvedEntrypoint` | Normalized entrypoint. |
| `ResolvedPackConfig` | Normalized pack settings. |
| `ResolvedSourcesPackConfig` | Normalized sources settings. |

## `ManifestContext`

```ts
interface ManifestContext {
  browser: BrowserTarget;
  manifestVersion: 2 | 3;
  mode: 'development' | 'production';
  command: string;
}
```

## `ResolvedBrowser`

```ts
interface ResolvedBrowser {
  target: BrowserTarget;
  manifestVersion: 2 | 3;
  manifestOverrides: Readonly<Record<string, unknown>>;
  define?: Readonly<Record<string, string>>;
  locales?: readonly string[];
}
```

## `ResolvedConfig` highlights

```ts
interface ResolvedConfig {
  root: string;
  configPath: string | null;
  entrypoints: readonly ResolvedEntrypoint[];
  browsers: readonly ResolvedBrowser[];
  manifest: ManifestInput;
  define?: Readonly<Record<string, string>>;
  outdir: string;
  publicDir: string;
  mode: 'development' | 'production';
  minify: boolean;
  sourcemap: SourcemapOption;
  browserApi: ResolvedBrowserApiConfig;
  webExt: ResolvedWebExtConfig;
  plugins: readonly AddonovaPlugin[];
  modules?: readonly AddonovaModule[];
  pack: ResolvedPackConfig;
}
```

See [Configuration reference](../reference/config/README.md) for every option.
