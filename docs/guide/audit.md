# Audit

`addonova audit` statically analyzes extension source for security, extension-specific, reliability, quality, and performance issues.

## Run

```bash
addonova audit
addonova audit src --security --browser-extension
addonova audit --format=json
addonova audit --format=sarif > audit.sarif
```

## Configure

In `addonova.config.ts`:

```ts
import { defineConfig } from 'addonova';

export default defineConfig({
  audit: {
    extends: 'recommended',
    failOn: 'error',
    ignorePatterns: ['dist/**'],
    rules: {
      'no-debug-console': 'warning',
    },
    overrides: [
      { files: ['scripts/**'], rules: { 'no-debug-console': 'off' } },
    ],
  },
});
```

## CI

```bash
addonova audit --format=json --max-warnings 0
```

Exit codes: `0` clean, `1` findings/threshold failed, `2` audit/config execution error.

## Suppressions

```js
// addonova-audit-disable-next-line no-eval -- vetted migration shim
eval(legacy);
```

Suppressions should be narrow and justified. Use `--show-suppressions` to audit them.

## Safe fixes

Only conservative fixes are auto-applied (e.g. string timer callbacks). Use:

```bash
addonova audit --fix-dry-run
addonova audit --fix
```
