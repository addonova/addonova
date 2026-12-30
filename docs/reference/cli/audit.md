# `addonova audit`

Run static security and quality analysis for extension source files.

## Usage

```bash
addonova audit [path] [options]
```

## What it does

- Discovers supported source files (`.js/.jsx/.mjs/.cjs/.ts/.tsx/.mts/.cts`)
- Parses with TypeScript AST (real syntax tree, not regex-only matching)
- Runs built-in rule packs (security, browser-extension, reliability, quality, performance)
- Applies `addonova.config.*` `audit` config, ignore patterns, overrides, and suppressions
- Optionally evaluates resolved manifest/browser context for manifest rules
- Reports deterministic diagnostics with stable rule IDs and source locations

## Options

- `--format <stylish|json|compact|sarif>`: output format (`--json` alias supported)
- `--security`, `--browser-extension`, `--quality`, `--performance`: run selected categories
- `--rule <id>`: run only specific rule(s) (repeatable)
- `--severity <error|warning|info>`: minimum severity to report
- `--fix`: apply safe fixes (currently limited to safe rules)
- `--fix-dry-run`: compute safe fixes without writing files
- `--max-warnings <n>`: fail when warning count exceeds limit
- `--no-cache`: disable audit cache
- `--changed`: audit changed git files (falls back to normal discovery when git is unavailable)
- `--show-suppressions`: include suppressed diagnostics in output

## Exit codes

- `0`: no diagnostics at/above fail threshold
- `1`: diagnostics found (or threshold exceeded)
- `2`: invalid audit config/options or audit execution failure

## Suppressions

Use line/block comments:

```js
// addonova-audit-disable-next-line no-eval -- reason
eval(code);

// addonova-audit-disable no-new-function
// ...
// addonova-audit-enable no-new-function
```

## Examples

```bash
addonova audit
addonova audit src --security --format=json
addonova audit --format=sarif > audit.sarif
addonova audit --rule no-eval --rule no-unsafe-innerhtml
addonova audit --fix-dry-run
addonova audit --changed --max-warnings 0
```
