import { spawn } from 'node:child_process';
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AddonovaError } from './errors.ts';
import { ADDONOVA_VERSION } from './version.ts';

export const BUILTIN_TEMPLATES = [
  'vanilla-js',
  'vanilla-ts',
  'react',
  'vue',
  'svelte',
] as const;

export type BuiltinTemplate = (typeof BUILTIN_TEMPLATES)[number];

export const PACKAGE_MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const;

export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export const TEMPLATE_LABELS: Readonly<Record<BuiltinTemplate, string>> = {
  'vanilla-js': 'Vanilla JavaScript',
  'vanilla-ts': 'Vanilla TypeScript',
  react: 'React + TypeScript',
  vue: 'Vue + TypeScript',
  svelte: 'Svelte + TypeScript',
};

export const DEFAULT_TEMPLATE: BuiltinTemplate = 'vanilla-ts';

const TEMPLATE_ALIASES: Readonly<Record<string, BuiltinTemplate>> = {
  javascript: 'vanilla-js',
  js: 'vanilla-js',
  ts: 'vanilla-ts',
  typescript: 'vanilla-ts',
  vanilla: 'vanilla-js',
};

const TEMPLATES_DIR = fileURLToPath(new URL('../../templates/', import.meta.url));

const TEXT_EXTENSIONS = new Set([
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.html',
  '.htm',
  '.css',
  '.i18n',
  '.md',
  '.txt',
  '.svg',
  '.yml',
  '.yaml',
]);

export interface InitProjectOptions {
  cwd: string;
  directory?: string;
  template?: string;
  packageManager?: PackageManager;
  git?: boolean;
  force?: boolean;
  env?: NodeJS.ProcessEnv;
  gitInit?: (root: string) => Promise<boolean>;
}

export interface InitProjectResult {
  root: string;
  template: string;
  label: string;
  packageManager: PackageManager;
  gitInitialized: boolean;
  files: readonly string[];
  warnings: readonly string[];
}

export async function initProject(
  options: InitProjectOptions,
): Promise<InitProjectResult> {
  const templateInput =
    options.template === undefined || options.template.trim() === ''
      ? DEFAULT_TEMPLATE
      : options.template.trim();
  const builtin = resolveBuiltinTemplate(templateInput);
  const root = path.resolve(options.cwd, options.directory ?? '.');
  const warnings: string[] = [];

  if (builtin === null) {
    throw unknownTemplateError(templateInput);
  }

  await assertTargetDirectory(root, options.force === true);
  await mkdir(root, { recursive: true });

  const bundled = path.join(TEMPLATES_DIR, builtin);
  if (!(await isDirectory(bundled))) {
    throw missingTemplatesError(builtin);
  }

  await copyDirectory(bundled, root);
  await finalizeTemplate(root);

  const gitInitialized =
    options.git === false
      ? false
      : await initializeGit(root, options.gitInit, warnings);
  const files = await listFiles(root);
  const packageManager = await detectPackageManager({
    cwd: options.cwd,
    ...(options.packageManager === undefined
      ? {}
      : { explicit: options.packageManager }),
    ...(options.env === undefined ? {} : { env: options.env }),
  });

  return {
    root,
    template: builtin,
    label: TEMPLATE_LABELS[builtin],
    packageManager,
    gitInitialized,
    files,
    warnings,
  };
}

export function isBuiltinTemplate(value: unknown): value is BuiltinTemplate {
  return (
    typeof value === 'string' &&
    (BUILTIN_TEMPLATES as readonly string[]).includes(value)
  );
}

export function resolveBuiltinTemplate(value: string): BuiltinTemplate | null {
  const normalized = value.trim().toLowerCase();

  if (isBuiltinTemplate(normalized)) {
    return normalized;
  }

  return TEMPLATE_ALIASES[normalized] ?? null;
}

export function isPackageManager(value: unknown): value is PackageManager {
  return (
    typeof value === 'string' &&
    (PACKAGE_MANAGERS as readonly string[]).includes(value)
  );
}

export async function detectPackageManager(options: {
  cwd: string;
  explicit?: PackageManager;
  env?: NodeJS.ProcessEnv;
}): Promise<PackageManager> {
  if (options.explicit !== undefined) {
    return options.explicit;
  }

  const env = options.env ?? process.env;
  const agent = env.npm_config_user_agent ?? '';
  const match = /^(npm|pnpm|yarn|bun)\//.exec(agent);

  if (match !== null && isPackageManager(match[1])) {
    return match[1];
  }

  const lockfiles: ReadonlyArray<readonly [string, PackageManager]> = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [file, manager] of lockfiles) {
    if (await isFile(path.join(options.cwd, file))) {
      return manager;
    }
  }

  return 'npm';
}


function unknownTemplateError(template: string): AddonovaError {
  return new AddonovaError({
    code: 'ADDONOVA_INIT_TEMPLATE_UNKNOWN',
    severity: 'error',
    message: `Unknown template "${template}".`,
    suggestion: `Use one of: ${BUILTIN_TEMPLATES.join(', ')}.`,
  });
}

async function assertTargetDirectory(
  root: string,
  force: boolean,
): Promise<void> {
  let info;

  try {
    info = await stat(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }

    throw error;
  }

  if (!info.isDirectory()) {
    throw new AddonovaError({
      code: 'ADDONOVA_INIT_DIRECTORY_INVALID',
      severity: 'error',
      message: `Target path is not a directory: ${root}`,
      suggestion: 'Choose a different directory or remove the existing file.',
    });
  }

  const entries = await readdir(root);

  if (entries.length > 0 && !force) {
    throw new AddonovaError({
      code: 'ADDONOVA_INIT_DIRECTORY_NOT_EMPTY',
      severity: 'error',
      message: `Target directory is not empty: ${root}`,
      suggestion: 'Use --force to scaffold into a non-empty directory.',
    });
  }
}

async function copyDirectory(source: string, destination: string): Promise<void> {
  const entries = await readdir(source, { withFileTypes: true });

  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);

    if (entry.isDirectory()) {
      await mkdir(to, { recursive: true });
      await copyDirectory(from, to);
    } else if (entry.isFile()) {
      await cp(from, to, { force: true });
    }
  }
}

async function finalizeTemplate(root: string): Promise<void> {
  const projectName = projectNameFromDirectory(root);
  const projectTitle = projectTitleFromName(projectName);

  await walk(root);

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      const filePath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(filePath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (entry.name === '_gitignore') {
        await rename(filePath, path.join(directory, '.gitignore'));
        continue;
      }

      if (!TEXT_EXTENSIONS.has(path.extname(entry.name))) {
        continue;
      }

      const source = await readFile(filePath, 'utf8');
      const next = source
        .replaceAll('__PROJECT_NAME__', projectName)
        .replaceAll('__PROJECT_TITLE__', projectTitle)
        .replaceAll('__ADDONOVA_VERSION__', ADDONOVA_VERSION);

      if (next !== source) {
        await writeFile(filePath, next, 'utf8');
      }
    }
  }
}

async function initializeGit(
  root: string,
  gitInit: ((root: string) => Promise<boolean>) | undefined,
  warnings: string[],
): Promise<boolean> {
  if (await exists(path.join(root, '.git'))) {
    return false;
  }

  try {
    return await (gitInit ?? defaultGitInit)(root);
  } catch (error) {
    warnings.push(
      `git init failed: ${error instanceof Error ? error.message : String(error)}`,
    );

    return false;
  }
}

function defaultGitInit(root: string): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    const child = spawn('git', ['init'], {
      cwd: root,
      stdio: 'ignore',
    });

    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) {
        resolve(true);
      } else {
        reject(new Error(`git init exited with code ${code ?? 'unknown'}`));
      }
    });
  });
}

async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];

  await walk('');

  return files.sort();

  async function walk(relativeDirectory: string): Promise<void> {
    const directory =
      relativeDirectory === ''
        ? root
        : path.join(root, relativeDirectory);
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') {
        continue;
      }

      const relativePath =
        relativeDirectory === ''
          ? entry.name
          : `${relativeDirectory}/${entry.name}`;

      if (entry.isDirectory()) {
        await walk(relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  }
}

function projectNameFromDirectory(root: string): string {
  const base = path.basename(root);
  const normalized = base
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '');

  if (normalized === '') {
    return 'addonova-extension';
  }

  if (normalized.startsWith('.') || normalized.startsWith('_')) {
    return `addonova-${normalized.slice(1)}`;
  }

  return normalized;
}

function projectTitleFromName(name: string): string {
  const words = name
    .split(/[-_.\s]+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));

  return words.length === 0 ? 'Addonova Extension' : words.join(' ');
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function isDirectory(directory: string): Promise<boolean> {
  try {
    return (await stat(directory)).isDirectory();
  } catch {
    return false;
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);

    return true;
  } catch {
    return false;
  }
}

function missingTemplatesError(template: string): AddonovaError {
  return new AddonovaError({
    code: 'ADDONOVA_INIT_TEMPLATES_MISSING',
    severity: 'error',
    message: `The bundled \"${template}\" template could not be found.`,
    suggestion: 'Reinstall addonova to restore the bundled templates.',
  });
}
