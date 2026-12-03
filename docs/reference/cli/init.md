---
title: addonova init
description: Scaffold a new extension from a bundled or remote template.
---

# `addonova init`

```bash
addonova init [directory] [options]
```

Creates a project without loading an existing configuration. When run in an
interactive terminal without a template or directory, `init` shows a template
selector and asks for a project name. Use the arrow keys to move, Enter to
select, and Esc to cancel. Cancelling exits successfully without writing files.

In a non-interactive environment, prompts are skipped: the template defaults to
`vanilla-ts` and the directory defaults to the current directory.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `-t`, `--template <name>` | prompted, or `vanilla-ts` | Bundled template, alias, or `gh:` source. |
| `--pm <manager>` | detected | `npm`, `pnpm`, `yarn`, or `bun`. |
| `--git` / `--no-git` | enabled | Initialize a git repository. |
| `--force` | false | Scaffold into a non-empty directory. |
| `--offline` | false | Use bundled templates only. |

Bundled templates: `vanilla-js`, `vanilla-ts`, `react`, `vue`, and `svelte`.
Aliases include `vanilla`, `javascript`, and `js` for `vanilla-js`, plus `ts`
and `typescript` for `vanilla-ts`. Remote templates use
`gh:owner/repo[/path][#ref]`.

The Vue template uses TypeScript render functions, so no Vue compiler plugin is
needed. The Svelte template ships a `loader` entry and compiler plugin in
`addonova.config.ts`.

## Examples

```bash
addonova init
addonova init my-extension
addonova init --template react
addonova init my-extension --template vue
addonova init my-extension --template svelte --pm pnpm
addonova init my-extension --template gh:owner/repo/templates/react
addonova init existing --force --offline
```

## Behavior

- Refuses a non-empty directory unless `--force` is passed.
- Writes template files, `package.json`, locales, and an Addonova config.
- Installs nothing; it prints the next install command.
- Runs `git init` unless `--no-git` is passed.
- Uses `giget` for remote templates and as a fallback when a bundled template is
  missing.

## Errors

| Code | Meaning |
| --- | --- |
| `ADDONOVA_INIT_DIRECTORY_NOT_EMPTY` | Target directory has files. |
| `ADDONOVA_INIT_TEMPLATE_UNKNOWN` | Template name is not bundled or valid. |
| `ADDONOVA_INIT_DOWNLOAD_FAILED` | Remote template download failed. |
| `ADDONOVA_INIT_OFFLINE` | A remote template was requested with `--offline`. |
