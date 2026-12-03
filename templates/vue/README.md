# __PROJECT_TITLE__

A Vue browser extension built with [Addonova](https://github.com/addonova/addonova).

## Scripts

- `npm run dev` — watch sources and rebuild on change.
- `npm run build` — build every configured browser target.
- `npm run pack` — package a previous build as an archive.
- `npm run typecheck` — type-check the project without emitting output.

## Load the extension

1. Install dependencies and build with `npm install && npm run build`.
2. Open `chrome://extensions`.
3. Enable developer mode.
4. Choose **Load unpacked** and select `dist/chrome`.

## Layout

- `src/entrypoints/background.ts` — background service worker.
- `src/entrypoints/content.ts` — content script.
- `src/entrypoints/popup/` — Vue popup (`main.ts`) and styles.
- `src/_locales/en.i18n` — localized manifest name and description.
- `public/` — files copied into the build output unchanged.
- `addonova.config.ts` — browsers and manifest defaults.

The popup uses Vue render functions so it builds without an extra Vue compiler
plugin.
