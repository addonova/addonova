import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import {
  copyPublicDirectory,
  getEntrypointOutputName,
  getOutputDirectory,
  toBundlerBuildInput,
  toBundlerEntrypoints,
  writeGeneratedAssets,
} from '../../src/core/build.ts';
import type {
  ResolvedBrowser,
  ResolvedConfig,
  ResolvedEntrypoint,
} from '../../src/core/config.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('build mapping', () => {
  it('maps entrypoints to explicit bundler output names', () => {
    const entrypoints: readonly ResolvedEntrypoint[] = [
      {
        name: 'background',
        input: path.resolve('src/background.ts'),
        kind: 'script',
      },
      {
        name: 'popup',
        input: path.resolve('src/popup/index.html'),
        kind: 'html',
      },
      {
        name: 'popup.html',
        input: path.resolve('src/other/index.html'),
        kind: 'html',
      },
      {
        name: 'theme',
        input: path.resolve('src/theme.css'),
        kind: 'style',
      },
    ];

    expect(getEntrypointOutputName(entrypoints[0] as ResolvedEntrypoint)).toBe(
      'background',
    );
    expect(getEntrypointOutputName(entrypoints[1] as ResolvedEntrypoint)).toBe(
      'popup.html',
    );
    expect(getEntrypointOutputName(entrypoints[2] as ResolvedEntrypoint)).toBe(
      'popup.html',
    );
    expect(toBundlerEntrypoints(entrypoints)).toEqual([
      {
        name: 'background',
        input: path.resolve('src/background.ts'),
        output: 'background',
        kind: 'script',
      },
      {
        name: 'popup',
        input: path.resolve('src/popup/index.html'),
        output: 'popup.html',
        kind: 'html',
      },
      {
        name: 'popup.html',
        input: path.resolve('src/other/index.html'),
        output: 'popup.html',
        kind: 'html',
      },
      {
        name: 'theme',
        input: path.resolve('src/theme.css'),
        output: 'theme',
        kind: 'style',
      },
    ]);
  });

  it('disambiguates output directories when multiple manifest versions exist', () => {
    const browsers: readonly ResolvedBrowser[] = [
      { target: 'chrome', manifestVersion: 2, manifestOverrides: {} },
      { target: 'chrome', manifestVersion: 3, manifestOverrides: {} },
      { target: 'firefox', manifestVersion: 3, manifestOverrides: {} },
    ];

    expect(getOutputDirectory('dist', browsers[0] as ResolvedBrowser, browsers)).toBe(
      path.join('dist', 'chrome-mv2'),
    );
    expect(getOutputDirectory('dist', browsers[1] as ResolvedBrowser, browsers)).toBe(
      path.join('dist', 'chrome-mv3'),
    );
    expect(getOutputDirectory('dist', browsers[2] as ResolvedBrowser, browsers)).toBe(
      path.join('dist', 'firefox'),
    );
  });

  it('copies public files without overwriting generated outputs', () => {
    const root = createProject({
      'public/icon.svg': '<svg></svg>\n',
      'public/nested/data.txt': 'public\n',
      'out/nested/data.txt': 'generated\n',
    });
    const publicDir = path.join(root, 'public');
    const outdir = path.join(root, 'out');

    const result = copyPublicDirectory(publicDir, outdir);

    expect(result.copied).toEqual(['icon.svg']);
    expect(existsSync(path.join(outdir, 'icon.svg'))).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      code: 'ADDONOVA_PUBLIC_SKIPPED',
      severity: 'warning',
    });
  });

  it('does nothing when the public directory is absent', () => {
    const root = createProject({});

    expect(copyPublicDirectory(path.join(root, 'public'), path.join(root, 'out')))
      .toEqual({
        copied: [],
        warnings: [],
      });
  });

  it('merges user defines with built-in defines where built-ins win', () => {
    const root = createProject({
      '.env': 'ADDONOVA_TOKEN=from-env\n',
      'node_modules/@addonova/browser/package.json': JSON.stringify({
        name: '@addonova/browser',
        version: '0.1.0',
        main: 'index.js',
      }),
      'node_modules/@addonova/browser/index.js': 'export {};\n',
    });
    const config = {
      root,
      browserApi: {
        mode: 'bundle',
        packageName: '@addonova/browser',
        define: true,
      },
      mode: 'production',
      entrypoints: [],
      minify: true,
      removeComments: false,
      sourcemap: false,
    } as unknown as ResolvedConfig;
    const browser: ResolvedBrowser = {
      target: 'chrome',
      manifestVersion: 3,
      manifestOverrides: {},
      define: {
        __DEV__: 'false',
        __ADDONOVA_BROWSER__: '"custom"',
        __ADDONOVA_MANIFEST_VERSION__: '99',
        'import.meta.env.MODE': '"custom"',
        'import.meta.env.ADDONOVA_TOKEN': '"custom"',
      },
    };

    const input = toBundlerBuildInput(
      config,
      browser,
      path.join(root, 'dist'),
    );

    expect(input.define).toEqual({
      __DEV__: 'false',
      __ADDONOVA_BROWSER__: '"chrome"',
      __ADDONOVA_MANIFEST_VERSION__: '3',
      'import.meta.env.MODE': '"production"',
      'import.meta.env.DEV': 'false',
      'import.meta.env.PROD': 'true',
      'import.meta.env.BROWSER': '"chrome"',
      'import.meta.env.MANIFEST_VERSION': '3',
      'import.meta.env.ADDONOVA_TOKEN': '"from-env"',
    });
  });

  it('writes generated assets and rejects paths outside the output directory', () => {
    const root = createProject({});
    const outdir = path.join(root, 'out');
    const written = writeGeneratedAssets(outdir, [
      { path: 'generated/config.json', contents: '{"ok":true}' },
      { path: 'root.txt', contents: new Uint8Array([104, 105]) },
    ]);

    expect(written).toEqual(['generated/config.json', 'root.txt']);
    expect(
      readFileSync(path.join(outdir, 'generated/config.json'), 'utf8'),
    ).toBe('{"ok":true}');
    expect(readFileSync(path.join(outdir, 'root.txt'), 'utf8')).toBe('hi');

    expect(() =>
      writeGeneratedAssets(outdir, [{ path: '../escape.txt', contents: '' }]),
    ).toThrow('not a relative output path');
    expect(() =>
      writeGeneratedAssets(outdir, [
        { path: path.join(root, 'absolute.txt'), contents: '' },
      ]),
    ).toThrow('not a relative output path');
  });
});

function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'addonova-build-unit-'));
  tempDirs.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents, 'utf8');
  }

  return root;
}
