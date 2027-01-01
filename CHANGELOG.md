# Changelog

All notable changes to `addonova` are documented here.


## [Unreleased]

## [1.3.4] - 2027-01-01

### Fixed

- `no-unused-import` and `no-unused-variable` now resolve usage through lexical
  scope analysis instead of counting identifier text across the file. References
  in closures/callbacks, import aliases and namespaces, re-exports, and shorthand
  properties mark the resolved binding as used, while property names,
  non-computed object keys, comments, strings, and shadowed inner variables no
  longer hide unused declarations.
- `no-unused-variable` now reports unused destructured bindings at their local
  name, and both rules handle `$` and `$`-prefixed identifiers (such as `$`)
  that word-boundary text matching previously failed to count.

## [1.3.3] - 2026-12-31

### Fixed

- `no-missing-timer-cleanup` no longer reports one-shot Promise delay timers
  such as `new Promise((resolve) => setTimeout(resolve, ms))` (including
  arrow/function wrappers like `() => resolve()` and global aliases like
  `window.setTimeout`) as missing cleanup. `setInterval` and other timers
  in the file are still reported.

## [1.3.2] - 2026-12-31

### Fixed

- `no-missing-listener-cleanup` no longer reports top-level `addListener`
  subscriptions in persistent extension contexts (such as background/service
  worker entrypoints) when no matching removal is found. DOM
  `addEventListener` usage and dynamic/looped `addListener` registrations
  without cleanup are still reported.

## [1.3.1] - 2026-12-30

### Fixed

- `no-insecure-http` no longer flags standard SVG/XML namespace URIs (such as
  `http://www.w3.org/2000/svg`) in `xmlns`/`xmlns:*` JSX attributes,
  `createElementNS`/`setAttributeNS` namespace arguments, or `xmlns` attribute
  values. Non-namespace `http://` URLs are still reported.
- `no-missing-timer-cleanup` now detects `setTimeout`/`setInterval` and
  `clearTimeout`/`clearInterval` calls by resolved callee path (including
  `window.`/`globalThis.`/`self.` globals and `timers`/`node:timers` named or
  namespace import aliases) on `CallExpression` nodes only. Imports without
  timer calls, identifier-only references, and unrelated `*.setTimeout` or
  `*.setInterval` method calls no longer trigger the warning.

## [1.3.0] - 2026-12-30

### Added

- Added `addonova audit` for AST-based static security and quality analysis of
  extension sources, with built-in rule packs for security, browser extension,
  reliability, quality, and performance, plus `addonova.config.*` `audit`
  configuration (`extends`, `rules`, `overrides`, `ignorePatterns`, `failOn`,
  `maxWarnings`, `cache`), inline suppressions, safe fixes, `--changed`, and
  `stylish`, `json`, `compact`, and `sarif` reporters.

### Changed

- Moved `typescript` from devDependencies to dependencies so the AST-based
  audit works after installation.
- Updated the optional `@addonova/browser` peer dependency to `^0.4.1`.
- `addonova audit` returns exit code `2` for audit/options configuration or
  execution errors (see `docs/reference/exit-codes.md`).

## [1.2.5] - 2026-12-27

### Added

- Added per-browser `locales` configuration to filter `_locales` sources and
  `public/_locales` directories for each target, with locale code validation and
  diagnostics for requested locales that are missing from locale sources.

### Changed

- Updated dependencies: `chokidar` to `^6.0.1`, `guchho` to `^1.1.1`,
  `@types/node` to `^26.6.12`, and `typescript` to `^7.1.2`. The optional
  `@addonova/browser` peer dependency now accepts `^0.4.0`.
- The minimum supported Node.js version is now `20.19.0`.

### Fixed

- Chromium dev launcher now falls back to `--load-extension` when CDP extension loading fails (for example when a Chromium-based browser closes the debug pipe), instead of failing the launch.

## [1.2.4] - 2026-12-06

### Fixed

- Windows Naver Whale detection now checks `Naver\Naver Whale\Application\whale.exe` candidates, preventing false `naver` browser-not-found reports when Whale is installed.


## [1.2.3] - 2026-12-04

### Fixed

- `addonova init` no longer hangs after scaffold completion in interactive
  terminals by pausing TTY stdin when a prompt settles.

## [1.2.2] - 2026-12-03

### Removed

- Removed remote template downloading and the `giget` dependency. `addonova init`
  now scaffolds only bundled local templates and works fully offline.
- Removed `TemplateDownloader`, `InitProjectOptions.downloader`,
  `InitProjectOptions.offline`, the `--offline` flag, and init error codes
  `ADDONOVA_INIT_DOWNLOAD_FAILED` and `ADDONOVA_INIT_OFFLINE`.

### Changed

- Unknown templates, including former remote `gh:`/GitHub/owner-repo sources,
  now fail with `ADDONOVA_INIT_TEMPLATE_UNKNOWN`.
- Missing bundled templates now fail with `ADDONOVA_INIT_TEMPLATES_MISSING`
  instead of attempting a network fallback.

- Replaced `@clack/prompts` with a built-in dependency-free TTY prompt helper
  for `addonova init`, preserving arrow-key selection, Enter, Esc/Ctrl+C cancel,
  and project name validation.


## [1.2.1] - 2026-12-03

### Fixed

- `addonova init` no longer spawns `git init` with `shell: true`, avoiding the
  Node `DEP0190` deprecation warning.
- Windows Opera detection now checks `opera.exe` candidates in addition to
  `launcher.exe`, preventing false `ADDONOVA_BROWSER_FALLBACK` warnings when
  Opera is installed.


## [1.2.0] - 2026-12-03

### Added

- `addonova init` now prompts interactively with a template selector and project
  name using a built-in prompt helper. Arrow keys navigate, Enter selects, and
  Esc cancels without writing files.
- Added bundled `vue` and `svelte` templates. The Svelte template uses the new
  `loader` config with a compiler plugin.
- Added a `loader` configuration option to map extra file extensions to bundler
  loaders.

### Changed

- The `vanilla` template alias now maps to `vanilla-js`. Added `javascript`,
  `js`, `ts`, and `typescript` aliases.
- The minimum supported Node.js version is now `20.12`.

### Fixed

- Fixed Firefox launches on Windows. `--remote-debugging-port` and `0` are now
  passed as separate arguments so the launcher waits for the real browser
  process instead of exiting before WebDriver BiDi is ready.
- Firefox WebDriver BiDi discovery now normalizes the reported WebSocket URL to
  the `/session` endpoint used for session commands.
- Firefox launch timeouts and early exits now include the most recent browser
  output, making launcher failures easier to diagnose.


## [1.1.1] - 2026-12-03

### Added

- Added build-time `define` support. Top-level `define` applies to every target,
  `browsers.<target>.define` overrides it per target, and values must be code
  strings. Built-in `__ADDONOVA_*` and `import.meta.env.*` defines take
  precedence over user keys.
- `defineBackground({ type: 'module' })` now emits `type: 'module'` for Firefox
  MV3 and Chromium-family MV3 backgrounds.

### Changed

- The optional `@addonova/browser` peer range is now `^0.3.0`.

### Fixed

- Firefox MV3 builds now generate `background.scripts` from the background
  entrypoint instead of an unsupported `background.service_worker`.
- SVG icon conversion now rejects icon paths that resolve outside the output
  directory instead of reading or writing outside the build. The new
  `ADDONOVA_ICON_SVG_OUTSIDE_OUTPUT` error reports the offending path.
- Manifest conversion now maps `side_panel` to `sidebar_action` for Firefox
  targets.


## [1.1.0] - 2026-12-01

### Added

- Public browser targets are now `chrome`, `chromium`, `edge`, `firefox`,
  `opera`, and `naver` in that order. Safari is not a target.
- `--browser all` expands to all six targets in the CLI; `all` is not a config
  target or target type.
- Top-level `manifestVersion` is a validated config default. Precedence is CLI
  `--manifest-version`, per-browser `manifest_version`, top-level
  `manifestVersion`, manifest hint, then the target default.
- Opera and Naver Whale are Chromium-family, MV3-only targets. MV2 requests for
  them fail with `ADDONOVA_CONFIG_MANIFEST`.
- Bundle mode now aliases Opera and Naver Whale to the external
  `@addonova/browser/opera` and `@addonova/browser/naver` subpaths.
- Bundle mode defines `__ADDONOVA_MANIFEST_VERSION__` alongside
  `__ADDONOVA_BROWSER__`; `define: false` disables both.
- The native launcher detects and launches Opera and Naver Whale, with
  same-family binary fallback and `webExt.binaries` keys for both targets.
- Builds now run a bounded parallel bundling stage with per-target plugin
  isolation, deterministic report order, once-per-build plugin lifecycle hooks,
  per-target build hooks, and a single `build:done`.
- Added `removeComments` to remove generated module-path comments from
  JavaScript and CSS output while preserving authored comments and updating
  source maps.

### Changed

- The optional `@addonova/browser` peer range is now `^0.2.1`.
- Updated the pinned `guchho` dependency to `1.1.0`.
- Added a scoped npm override so `@guchho/test@0.0.2` satisfies Guchho's stale
  optional peer range without disabling peer checks globally.


## [1.0.9]

### Fixed

- Fixed a native crash (`ADDONOVA_BUNDLER_SERVICE_FAILED`, exit code
  `3221225477` / `0xC0000005`) that aborted `addonova dev`. Source maps default
  to on in development, and the bundled Guchho linker could record a source
  mapping against an empty line-offset table and index out of bounds. The pinned
  `guchho` dependency is bumped to `1.0.10`, which skips such mappings instead of
  dereferencing a null pointer.

### Changed

- Updated the pinned `guchho` dependency from `1.0.9` to `1.0.10`.


## [1.0.8]

### Added

- Manifest SVG icon conversion: `icons` and `action.default_icon` SVG references
  are rasterized to PNG at build time at configurable sizes through
  `icons.convertSvg` and `icons.sizes` (default `[32, 48, 64, 128]`). Bundled
  templates now ship a single `public/icons/logo.svg` source.
- Additional launcher targets beyond the manifest targets: `brave`, `arc`,
  `dia`, `chrome-beta`, `chrome-canary`, `chrome-dev`, `edge-beta`,
  `edge-canary`, `edge-dev`, `firefox-nightly`, `firefox-developer-edition`, and
  `zen`.
- Same-family browser binary fallback (for example `chrome` -> `chromium` ->
  `brave`) with the new `ADDONOVA_BROWSER_FALLBACK` warning, plus
  `resolveBrowserBinary()` and `browserNotFoundError()` exports.
- `webExt.dataPersistence` (`none`, `project`, or `user`) and
  `webExt.projectDataDir` for choosing where persistent profiles are stored.
- Standalone `installChromium()` and `installFirefox()` helpers for loading an
  unpacked extension into a running browser, plus `LAUNCHER_TARGETS`,
  `isLauncherTarget()`, `BROWSER_FAMILY`, and `BROWSER_FALLBACKS` exports.
- `ADDONOVA_ICON_SVG_CONVERTED`, `ADDONOVA_ICON_SVG_UNSUPPORTED`,
  `ADDONOVA_ICON_SVG_MISSING`, and `ADDONOVA_ICON_SVG_INVALID` diagnostics.
- `ADDONOVA_BROWSER_FALLBACK` and `ADDONOVA_WEBEXT_OPTION_CONFLICT`
  diagnostics.

### Changed

- `webExt.binaries` accepts the additional launcher targets, not only the four
  manifest targets.
- `webExt.keepProfileChanges` is now an alias for
  `dataPersistence: 'project'`. When both are set, `dataPersistence` wins and an
  `ADDONOVA_WEBEXT_OPTION_CONFLICT` warning is reported.
- Browser binary detection covers more install locations and falls back to
  another browser of the same family when the requested target is missing.

## [1.0.7]

### Added

- File-based entrypoint discovery under `src/entrypoints/`, including
  background, content scripts, HTML pages, styles, and assets.
- `defineBackground`, `defineContentScript`, `defineUnlistedScript`,
  `definePage`, and content script context helpers through the `addonova/defines`
  subpath.
- Manifest synthesis for background, content scripts and CSS, popup, options,
  side panel, devtools, sandbox, and URL overrides.
- Localized manifest support for `public/_locales/<locale>/messages.json` and
  flat `src/_locales/<locale>.i18n` sources, including generated
  `messages.json` output and `__MSG_` manifest validation.
- Manifest functions with a per-target context, `package.json` name/version
  defaults, prerelease `version_name` handling, and icon auto-discovery.
- Dotenv loading with `import.meta.env` defines for mode, browser, manifest
  version, `ADDONOVA_*`, and `VITE_*` variables.
- Automatic MV2/MV3 conversion for action, host permissions, background, and web
  accessible resources, with an opt-out `convertManifest` setting.
- `srcDir`, `entrypointsDir`, and per-entrypoint browser `include`/`exclude`
  configuration.
- `addonova init [directory]` command that scaffolds a working extension
  without loading a project configuration.
- Bundled `vanilla-ts`, `vanilla-js`, and `react` templates, plus the `vanilla`
  alias for `vanilla-ts`.
- Default English `_locales` catalogs and localized manifest fields in bundled
  templates.
- Templates now depend on `@addonova/browser` and use it with
  `browserApi: 'bundle'` in background, content, and popup code.
- Remote templates through `giget` using `gh:owner/repo[/path][#ref]` sources.
- `--template`, `--pm`, `--git`/`--no-git`, `--force`, and `--offline` init
  options.
- `initProject`, template metadata, package-manager detection, and related types
  exported from the public API.
- Unit and integration coverage for scaffolding, generated project builds, and
  git handling.
- Native browser launcher for `addonova dev`, supporting Chrome, Chromium, Edge,
  and Firefox without depending on `web-ext`.
- Automatic browser binary detection per platform, plus custom executables via
  `webExt.binaries`.
- `webExt` configuration for `chromiumArgs`, `firefoxArgs`, `startUrls`,
  persistent profiles, `keepProfileChanges`, and `disabled`.
- Launcher defaults from `webExt` in project `addonova.config.*`, with optional
  user defaults from `~/.addonova/addonova.config.*`.
- Isolated temporary browser profiles by default, with cleanup on shutdown and
  persistent profile support.
- Chromium extension loading through CDP over `--remote-debugging-pipe` with a
  `--load-extension` fallback, and Firefox extension loading through WebDriver
  BiDi.
- Automatic extension reload after successful rebuilds, relaunch after browser
  exits, and non-fatal launch warnings.
- Development auto-reload: a loopback WebSocket client is injected into the
  background script or service worker to reload matching tabs and the extension
  after successful rebuilds.
- Development-only manifest additions: `tabs`, MV3 `scripting`, and a
  ` (Development)` name suffix.
- `--debug` for structured JSON dev lifecycle diagnostics on stderr.
- Extensibility hooks: `config:resolved`, `entrypoints:found`,
  `entrypoints:resolved`, `build:manifestGenerated`, `build:publicAssets`,
  `build:done`, and `dev:reload`, with deterministic module-then-config ordering.
- Module system with `modules` configuration, automatic `modules/*` discovery,
  `defineAddonovaModule()`, module entrypoints, aliases, generated files, and
  typed hooks.
- Generated asset writing for `build:publicAssets`, exported as
  `writeGeneratedAssets()`.
- `addonova zip` command that always produces a ZIP archive, plus repeatable
  `--include` and `--exclude` glob filters for packaged files.
- `pack.include`, `pack.exclude`, and `pack.sources` configuration for filtered
  archives and Firefox source archives, with `pack.sources.root`,
  `pack.sources.include`, and `pack.sources.exclude`.
- `addonova analyze` command with a human-readable bundle report and `--json`
  output, plus the exported `analyzeProject()` API.
- `addonova doctor` environment diagnostics with human-readable and `--json`
  output, plus the exported `collectDoctorReport()` API. Checks Node.js,
  Guchho, configuration, entrypoints, browser binaries, and bundled browser API
  resolution.
- Glob matching helpers exported as `matchesGlob()`, `matchesAny()`,
  `matchesDirectory()`, `filterPaths()`, and `expandBraces()`.
- `ADDONOVA_ANALYZE_FAILED`, `ADDONOVA_PACK_EMPTY`,
  `ADDONOVA_PACK_MANIFEST_EXCLUDED`, `ADDONOVA_PACK_SOURCES_MISSING`,
  `ADDONOVA_PACK_SOURCES_EMPTY`, `ADDONOVA_PACK_SOURCES_FAILED`, and
  `ADDONOVA_PACK_SOURCES_UNSUPPORTED` diagnostics.
- `ADDONOVA_HOOK_FAILED`, `ADDONOVA_MODULE_LOAD_FAILED`,
  `ADDONOVA_MODULE_INVALID`, `ADDONOVA_MODULE_SETUP_FAILED`,
  `ADDONOVA_MODULE_DUPLICATE`, and `ADDONOVA_GENERATED_ASSET_INVALID`
  diagnostics.
- `ADDONOVA_WEB_EXT_CONFIG_INVALID`, `ADDONOVA_BROWSER_NOT_FOUND`,
  `ADDONOVA_BROWSER_LAUNCH_FAILED`, and
  `ADDONOVA_BROWSER_EXTENSION_LOAD_FAILED` diagnostics.
- Public exports for launcher configuration, browser detection, adapters, and
  launcher types.
- `@addonova/browser` peer range and bundled templates now target `^0.2.0`,
  which adds typed storage, type-safe messaging, content-script context and UI
  helpers, i18n helpers, and fake-browser testing utilities.

### Changed

- `addonova dev` now launches configured browsers and reloads the extension on
  rebuilds.
- Build and dev now run public-asset and manifest hooks for every target and
  merge module-provided aliases into the bundler alias map.
- Editing a module file in `dev` reloads configuration and module setup before
  rebuilding.
- Dev rebuilds now print cycle timing and target success counts; launcher reloads
  are skipped when an injected reload client handles the rebuild.
- Dev output is published in place while a browser is running so Windows file
  locks are avoided; the directory swap is still used when no browser is
  running.
- `pack` and `zip` accept filters, preserve nested paths by staging filtered
  files, and can write source archives for Firefox targets.
- Dedicated project `web-ext.config.*` files are no longer read; launcher
  defaults belong under `webExt` in `addonova.config.*`. User-level defaults now
  use `~/.addonova/addonova.config.*`.
- Bundled templates now use convention-based `src/entrypoints/` layouts and
  `define*` helpers instead of explicit entrypoint configuration.

### Fixed

- `browserApi: 'bundle'` now detects installed ESM-only browser API packages
  that do not expose a CommonJS `require` export.

## [1.0.6] - 2026-11-10

### Added

- `browserApi` configuration option with `external` and `bundle` modes.
- `--browser-api <external|bundle>` CLI option.
- Per-target aliasing of `@addonova/browser` to its browser-specific subpath in
  bundle mode.
- `__ADDONOVA_BROWSER__` compile-time definition in bundle mode.
- `ADDONOVA_BROWSER_API_NOT_FOUND` diagnostic when bundle mode is selected but
  the package cannot be resolved.
- Optional peer dependency on `@addonova/browser`.

### Changed

- `@addonova/browser` externalization is now controlled by configuration instead
  of being forced by the Guchho adapter.
- `addonova info` reports the active browser API mode.
- `build` and `dev` summaries now show output files and sizes instead of a
  compact output count.
- `info` prints an aligned key/value table.
- `validate`, `clean`, and `pack` use styled success, warning, and error output.

### Notes

- `external` remains the default mode, so existing projects keep their current
  behavior.
- Alias and externalization are mutually exclusive; bundle mode never
  externalizes `@addonova/browser`.


