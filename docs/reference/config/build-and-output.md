---
title: Build and output
description: outdir, publicDir, mode, minify, removeComments, sourcemap, and browserApi.
---

# Build and output

## `outdir`

Type: `string` - default `dist`.

Output directory, resolved from the configuration file.

```ts
export default defineConfig({
  outdir: 'build',
});
```

## `publicDir`

Type: `string` - default `public`.

Files copied into each target after a successful build. A collision with a
generated path produces a warning; generated output wins.

```ts
export default defineConfig({
  publicDir: 'static',
});
```

## `mode`

Type: `development | production` - default `production`.

`dev` defaults to `development`. Mode affects defaults, environment defines,
and development-only manifest additions.

```ts
export default defineConfig({
  mode: 'development',
});
```

## `minify`

Type: `boolean`.

Default: `true` in production, `false` in development.

```ts
export default defineConfig({
  minify: false,
});
```

## `removeComments`

Type: `boolean` - default `false`.

Removes bundler-generated module-path comments such as
`// node_modules/@addonova/browser/dist/shared/capabilities.js` in JavaScript and
`/* src/entrypoints/popup/style.css */` in CSS. Authored comments and code
formatting are preserved. Source maps are updated to match the shorter output.

```ts
export default defineConfig({
  removeComments: true,
});
```

## `sourcemap`

Type: `boolean | 'none' | 'inline' | 'external' | 'linked' | 'both'`.

Default: `true` in development, `false` in production.

```ts
export default defineConfig({
  sourcemap: 'linked',
});
```

CLI forms:

```bash
addonova build --sourcemap
addonova build --sourcemap=inline
addonova build --no-sourcemap
```

## `browserApi`

Type: `'external' | 'bundle' | { mode?, package?, define? }`

Default: `'external'`.

```ts
export default defineConfig({
  browserApi: 'bundle',
});
```

Object form:

```ts
export default defineConfig({
  browserApi: {
    mode: 'bundle',
    package: '@addonova/browser',
    define: true,
  },
});
```

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `mode` | `external` or `bundle` | `external` | Integration mode. |
| `package` | string | `@addonova/browser` | Package to alias in bundle mode. |
| `define` | boolean | `true` | Define `__ADDONOVA_BROWSER__` and `__ADDONOVA_MANIFEST_VERSION__`. |

External mode keeps the package and its known public subpaths out of the bundle.
Bundle mode aliases the package root to the target adapter and sets the target
and manifest-version defines: Opera maps to `@addonova/browser/opera`, Naver
Whale to `@addonova/browser/naver`, and Chrome to `@addonova/browser/chrome`.

## `define`

Type: `Record<string, string>` - default `{}`.

Build-time constants substituted into JavaScript. Values must be code strings, so
wrap string literals with `JSON.stringify()` and pass booleans or numbers as
their source form.

```ts
export default defineConfig({
  define: {
    __DEV__: 'false',
    __VERSION__: JSON.stringify('1.0.0'),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
});
```

Root defines apply to every target. A target can override them under its
`browsers` entry:

```ts
export default defineConfig({
  define: { __DEV__: 'false' },
  browsers: {
    chrome: { define: { __DEV__: 'true' } },
    firefox: {},
  },
});
```

Merge order is root define, then per-browser define. Built-in
`__ADDONOVA_*` and `import.meta.env.*` values are applied last, so a user define
cannot override them.

## `loader`

Type: `Record<string, string>` - default `{}`.

Maps an extra file extension to a bundler loader. Use it with a plugin
`transform` to build file formats the bundler does not handle by default, such
as Svelte components.

```ts
import { compile } from 'svelte/compiler';

export default defineConfig({
  loader: { '.svelte': 'js' },
  plugins: [
    {
      name: 'svelte',
      transform(code, id) {
        if (!id.endsWith('.svelte')) {
          return null;
        }

        return compile(code, { filename: id, generate: 'client' }).js.code;
      },
    },
  ],
});
```

Keys must be file extensions starting with `.`. Values are loader names such as
`js`, `jsx`, `ts`, `tsx`, `json`, `css`, `html`, `text`, `base64`, `dataurl`,
`file`, `binary`, `copy`, or `empty`. The extension mapping also lets the
plugin `transform` hook receive files with that extension.

## Environment defines

Dotenv files load in this order, later files winning:

1. `.env`
2. `.env.local`
3. `.env.<mode>`
4. `.env.<mode>.local`
5. `.env.<browser>`
6. `.env.<browser>.local`

Only `ADDONOVA_*` and `VITE_*` variables are exposed, alongside `MODE`, `DEV`,
`PROD`, `BROWSER`, and `MANIFEST_VERSION`.
