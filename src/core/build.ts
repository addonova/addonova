import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import type {
  BundlerAdapter,
  BundlerBuildInput,
  BundlerBuildResult,
  BundlerEntrypoint,
  BundlerTransform,
} from '../bundler/adapter.ts';
import { guchhoAdapter } from '../bundler/guchho.ts';
import {
  assertBrowserApiInstalled,
  getBrowserApiBundlerSettings,
} from '../browser/api-integration.ts';
import { collectContentScriptCss } from '../browser/content-css.ts';
import {
  buildManifest,
  resolveManifestObject,
  writeManifest,
} from '../browser/manifest.ts';
import {
  collectLocales,
  getManifestDefaultLocale,
} from '../browser/locales.ts';
import { isEntrypointForBrowser } from './entrypoints.ts';
import { loadBuildEnv, toImportMetaEnvDefines } from './env.ts';
import {
  createPluginManager,
  mergePluginDiagnostics,
} from '../plugins/manager.ts';
import { AddonovaError } from './errors.ts';
import type { Diagnostic } from './errors.ts';
import { createHookManager } from '../hooks/manager.ts';
import type { GeneratedAsset } from '../hooks/types.ts';
import type {
  ResolvedBrowser,
  ResolvedConfig,
  ResolvedEntrypoint,
} from './config.ts';

export interface ProjectBuildResult {
  browser: ResolvedBrowser;
  outdir: string;
  result: BundlerBuildResult;
  publicWarnings: readonly Diagnostic[];
  manifest: Readonly<Record<string, unknown>> | null;
  manifestPath: string | null;
  manifestDiagnostics: readonly Diagnostic[];
}

export interface BuildProjectOptions {
  adapter?: BundlerAdapter;
  dispose?: boolean;
  transforms?: readonly BundlerTransform[];
}

export const BUILD_CONCURRENCY = 2;

interface TargetBundleBuild {
  readonly browser: ResolvedBrowser;
  readonly outdir: string;
  readonly result: BundlerBuildResult;
}

export async function buildProject(
  config: ResolvedConfig,
  options: BuildProjectOptions = {},
): Promise<readonly ProjectBuildResult[]> {
  const adapter = options.adapter ?? guchhoAdapter;
  const lifecyclePluginManager = createPluginManager(config.plugins);
  const hookManager = createHookManager(config.hookRegistrations);
  let started = false;

  try {
    await lifecyclePluginManager.buildStart();
    started = true;

    const bundles = await mapWithConcurrency(
      config.browsers,
      BUILD_CONCURRENCY,
      (browser) =>
        runBundleStage(config, browser, adapter, options.transforms),
    );
    const reports: ProjectBuildResult[] = [];

    for (const bundle of bundles) {
      reports.push(await runFinalizeStage(config, bundle, hookManager));
    }

    await hookManager.run('build:done', { config, reports });

    return reports;
  } finally {
    try {
      if (started) {
        await lifecyclePluginManager.buildEnd();
      }
    } finally {
      if (options.dispose ?? true) {
        await adapter.dispose?.();
      }
    }
  }
}

async function runBundleStage(
  config: ResolvedConfig,
  browser: ResolvedBrowser,
  adapter: BundlerAdapter,
  extraTransforms: readonly BundlerTransform[] | undefined,
): Promise<TargetBundleBuild> {
  const pluginManager = createPluginManager(config.plugins);
  const outdir = getOutputDirectory(
    config.outdir,
    browser,
    config.browsers,
  );
  const transforms = [
    ...pluginManager.transforms,
    ...(extraTransforms ?? []),
  ];
  const result = mergePluginDiagnostics(
    await adapter.build(
      toBundlerBuildInput(config, browser, outdir, transforms),
    ),
    pluginManager.takeDiagnostics(),
  );

  return { browser, outdir, result };
}

async function runFinalizeStage(
  config: ResolvedConfig,
  bundle: TargetBundleBuild,
  hookManager: ReturnType<typeof createHookManager>,
): Promise<ProjectBuildResult> {
  const { browser, outdir, result } = bundle;
  const publicCopy = result.success
    ? copyPublicDirectory(config.publicDir, outdir, {
        ...(browser.locales === undefined
          ? {}
          : { includeLocales: browser.locales }),
      })
    : { copied: [], warnings: [] };
  const resolvedManifest = result.success
    ? resolveManifestObject(config.manifest, browser, {
        mode: config.mode,
        command: 'build',
        defaults: config.manifestDefaults,
      })
    : null;
  const locales =
    result.success && resolvedManifest !== null
      ? collectLocales({
          root: config.root,
          srcDir: config.srcDir ?? 'src',
          publicDir: config.publicDir,
          defaultLocale: getManifestDefaultLocale(resolvedManifest),
          ...(browser.locales === undefined
            ? {}
            : { includeLocales: browser.locales }),
        })
      : null;
  const assets: GeneratedAsset[] = [];

  if (result.success) {
    await hookManager.run('build:publicAssets', {
      config,
      browser,
      outdir,
      assets,
    });

    if (locales !== null) {
      assets.push(...locales.files);
    }

    writeGeneratedAssets(outdir, assets);
  }

  let builtManifest = result.success
    ? buildManifest(config.manifest, browser, {
        outdir,
        checkFiles: true,
        mode: config.mode,
        command: 'build',
        defaults: config.manifestDefaults,
        entrypoints: config.entrypoints,
        convertManifest: config.convertManifest,
        iconDir: outdir,
        svgIcons: {
          enabled: config.icons.convertSvg,
          sizes: config.icons.sizes,
        },
        contentScriptCss: collectContentScriptCss({
          config,
          browser: browser.target,
          outdir,
          metafile: result.metafile,
        }),
        locales: locales ?? undefined,
      })
    : null;

  if (builtManifest !== null) {
    const diagnostics = [...builtManifest.diagnostics];

    await hookManager.run('build:manifestGenerated', {
      config,
      browser,
      manifest: builtManifest.manifest,
      diagnostics,
    });

    builtManifest = {
      manifest: builtManifest.manifest,
      diagnostics,
      hasErrors: diagnostics.some(
        (diagnostic) => diagnostic.severity === 'error',
      ),
    };
  }

  const manifestPath =
    builtManifest !== null && !builtManifest.hasErrors
      ? writeManifest(outdir, builtManifest.manifest)
      : null;

  return {
    browser,
    outdir,
    result,
    publicWarnings: publicCopy.warnings,
    manifest: builtManifest?.manifest ?? null,
    manifestPath,
    manifestDiagnostics: builtManifest?.diagnostics ?? [],
  };
}

async function mapWithConcurrency<Value, Result>(
  values: readonly Value[],
  limit: number,
  mapper: (value: Value, index: number) => Promise<Result>,
): Promise<Result[]> {
  const results = new Array<Result>(values.length);
  let nextIndex = 0;
  let firstError: unknown;

  const workers = Array.from(
    { length: Math.min(Math.max(limit, 1), values.length) },
    async () => {
      while (firstError === undefined) {
        const index = nextIndex;
        nextIndex += 1;

        if (index >= values.length) {
          return;
        }

        try {
          results[index] = await mapper(values[index] as Value, index);
        } catch (error) {
          firstError = error;
        }
      }
    },
  );

  await Promise.all(workers);

  if (firstError !== undefined) {
    throw firstError;
  }

  return results;
}

export function toBundlerBuildInput(
  config: ResolvedConfig,
  browser: ResolvedBrowser,
  outdir: string,
  transforms?: readonly BundlerTransform[],
): BundlerBuildInput {
  assertBrowserApiInstalled(config.root, config.browserApi);

  const browserApi = getBrowserApiBundlerSettings(
    browser.target,
    config.browserApi,
    browser.manifestVersion,
  );
  const env = loadBuildEnv({
    root: config.root,
    mode: config.mode,
    browser: browser.target,
    manifestVersion: browser.manifestVersion,
  });
  const define = {
    ...(browser.define ?? {}),
    ...browserApi.define,
    ...toImportMetaEnvDefines(env),
  };
  const alias = {
    ...(config.alias ?? {}),
    ...browserApi.alias,
  };

  return {
    root: config.root,
    outdir,
    mode: config.mode,
    entrypoints: toBundlerEntrypoints(
      config.entrypoints.filter((entrypoint) =>
        isEntrypointForBrowser(entrypoint, browser.target),
      ),
    ),
    format: 'iife',
    bundle: true,
    splitting: false,
    treeShaking: config.mode === 'production',
    minify: config.minify,
    minifyHtml: config.minify,
    removeComments: config.removeComments,
    sourcemap: config.sourcemap,
    metafile: true,
    ...(Object.keys(alias).length === 0 ? {} : { alias }),
    ...(Object.keys(define).length === 0 ? {} : { define }),
    ...(config.loader === undefined ? {} : { loader: config.loader }),
    external: [...browserApi.external],
    ...(transforms === undefined ? {} : { transforms }),
  };
}

export function getOutputDirectory(
  outdir: string,
  browser: ResolvedBrowser,
  browsers: readonly ResolvedBrowser[] = [browser],
): string {
  const versions = new Set(
    browsers
      .filter((candidate) => candidate.target === browser.target)
      .map((candidate) => candidate.manifestVersion),
  );
  const directory =
    versions.size > 1
      ? `${browser.target}-mv${browser.manifestVersion}`
      : browser.target;

  return path.join(outdir, directory);
}

export function toBundlerEntrypoints(
  entrypoints: readonly ResolvedEntrypoint[],
): readonly BundlerEntrypoint[] {
  return entrypoints.map((entrypoint) => ({
    name: entrypoint.name,
    input: entrypoint.input,
    output: getEntrypointOutputName(entrypoint),
    kind: entrypoint.kind,
  }));
}

export function getEntrypointOutputName(entrypoint: ResolvedEntrypoint): string {
  if (entrypoint.kind !== 'html') {
    return entrypoint.name;
  }

  return entrypoint.name.endsWith('.html')
    ? entrypoint.name
    : `${entrypoint.name}.html`;
}

export function writeGeneratedAssets(
  outdir: string,
  assets: readonly GeneratedAsset[],
): readonly string[] {
  const written: string[] = [];

  for (const asset of assets) {
    const normalized = asset.path.replaceAll('\\', '/');

    if (
      normalized.trim() === '' ||
      path.isAbsolute(normalized) ||
      path.posix.isAbsolute(normalized) ||
      normalized.split('/').includes('..')
    ) {
      throw new AddonovaError({
        code: 'ADDONOVA_GENERATED_ASSET_INVALID',
        severity: 'error',
        message: `Generated asset path "${asset.path}" is not a relative output path.`,
        suggestion:
          'Use a relative path inside the output directory, such as "generated/config.json".',
      });
    }

    const target = path.resolve(outdir, normalized);
    const relative = path.relative(outdir, target);

    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new AddonovaError({
        code: 'ADDONOVA_GENERATED_ASSET_INVALID',
        severity: 'error',
        message: `Generated asset path "${asset.path}" escapes the output directory.`,
        suggestion:
          'Use a relative path inside the output directory, such as "generated/config.json".',
      });
    }

    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, asset.contents);
    written.push(normalized);
  }

  return written;
}

export interface PublicCopyOptions {
  generatedPaths?: ReadonlySet<string>;
  includeLocales?: readonly string[];
}

export interface PublicCopyResult {
  copied: readonly string[];
  warnings: readonly Diagnostic[];
}

export interface PublicCopyOptions {
  generatedPaths?: ReadonlySet<string>;
}

export function copyPublicDirectory(
  publicDir: string,
  outdir: string,
  options: PublicCopyOptions = {},
): PublicCopyResult {
  if (!existsSync(publicDir)) {
    return { copied: [], warnings: [] };
  }

  const copied: string[] = [];
  const warnings: Diagnostic[] = [];
  const includeLocales = normalizePublicLocaleFilter(options.includeLocales);

  walk('');

  return { copied, warnings };

  function walk(relativeDirectory: string): void {
    const sourceDirectory = path.join(publicDir, relativeDirectory);
    const entries = readdirSync(sourceDirectory, { withFileTypes: true });

    for (const entry of entries) {
      const relativePath = path.join(relativeDirectory, entry.name);
      const sourcePath = path.join(publicDir, relativePath);
      const targetPath = path.join(outdir, relativePath);
      const pathKey = relativePath.split(path.sep).join('/');

      if (entry.isSymbolicLink()) {
        warnings.push({
          code: 'ADDONOVA_PUBLIC_SYMLINK_SKIPPED',
          severity: 'warning',
          message: `Public symlink "${relativePath}" was not copied.`,
          location: { file: sourcePath },
          suggestion: 'Replace the symlink with a real file or directory.',
        });
        continue;
      }

      if (entry.isDirectory()) {
        if (shouldSkipPublicLocaleDirectory(pathKey, includeLocales)) {
          continue;
        }

        mkdirSync(targetPath, { recursive: true });
        walk(relativePath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const collides =
        options.generatedPaths === undefined
          ? existsSync(targetPath)
          : options.generatedPaths.has(pathKey);

      if (collides) {
        warnings.push({
          code: 'ADDONOVA_PUBLIC_SKIPPED',
          severity: 'warning',
          message: `Public asset "${relativePath}" was not copied because the build already produced that path.`,
          location: { file: targetPath },
          suggestion:
            'Rename the generated output or the public asset so the paths do not collide.',
        });
        continue;
      }

      mkdirSync(path.dirname(targetPath), { recursive: true });
      copyFileSync(sourcePath, targetPath);
      copied.push(pathKey);
    }
  }
}

function normalizePublicLocaleFilter(
  locales: readonly string[] | undefined,
): ReadonlySet<string> | undefined {
  if (locales === undefined) {
    return undefined;
  }

  return new Set(
    locales
      .map((locale) => locale.toLowerCase().replaceAll('-', '_'))
      .filter((locale) => locale !== ''),
  );
}

function shouldSkipPublicLocaleDirectory(
  relativePath: string,
  includeLocales: ReadonlySet<string> | undefined,
): boolean {
  if (includeLocales === undefined) {
    return false;
  }

  const parts = relativePath.split('/');

  if (parts.length !== 2 || parts[0] !== '_locales') {
    return false;
  }

  const locale = parts[1];

  if (locale === undefined) {
    return false;
  }

  return !includeLocales.has(locale.toLowerCase().replaceAll('-', '_'));
}
