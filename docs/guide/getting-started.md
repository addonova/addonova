---
title: Getting started
description: Install Addonova, scaffold a project, and run a first build.
---

# Getting started

## Requirements

- Node.js 20 or newer.
- Chrome, Chromium, Edge, Firefox, Opera, or Naver Whale for `addonova dev`.

## Install

Add Addonova to a project:

```bash
npm install --save-dev addonova
```

Or scaffold a complete project:

```bash
npx addonova@latest init my-extension
cd my-extension
npm install
```

`init` does not install dependencies. Run it without arguments to pick a
template and project name interactively with the arrow keys and Enter. Bundled
templates already include `@addonova/browser` and enable bundle mode.

Bundled templates are `vanilla-js` (aliases `vanilla`, `javascript`, `js`),
`vanilla-ts` (aliases `ts`, `typescript`), `react`, `vue`, and `svelte`. Use a
remote template with a `gh:` source:

```bash
npx addonova@latest init my-extension --template gh:owner/repo/path#ref
```

## First build

```bash
npx addonova build
```

By default the build targets Chrome with Manifest V3 and writes to `dist/chrome/`:

```text
dist/
└── chrome/
    ├── manifest.json
    ├── background.js
    └── ...
```

Build several targets:

```bash
npx addonova build --browser chrome --browser firefox
npx addonova build --browser all
```

`--browser all` is CLI-only and builds the six public targets: `chrome`,
`chromium`, `edge`, `firefox`, `opera`, and `naver`. Opera and Naver Whale are
MV3-only.

## Development

```bash
npx addonova dev
```

`dev` watches the project, rebuilds on change, launches each configured
browser unless `webExt.disabled` is true, and reloads the extension after
successful rebuilds.

## Package

```bash
npx addonova pack
```

Archives are written to `dist/` (or the configured `outdir`) with a derived
target name unless `pack.outFile` is configured. For Firefox review, add
`--sources` or set `pack.sources`; source archives require a Firefox target.

Next: [Core concepts](core-concepts.md).
