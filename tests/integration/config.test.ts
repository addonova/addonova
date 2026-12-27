import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import {
  findConfigFile,
  resolveProjectConfig,
} from '../../src/core/config.ts';
import { AddonovaError } from '../../src/core/errors.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('configuration resolution', () => {
  it('loads a TypeScript config and normalizes paths, browsers, and entrypoints', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: {
    background: 'src/background.ts',
    popup: 'src/popup/index.html',
  },
  browsers: {
    chrome: { action: { default_title: 'Demo' } },
    firefox: {},
  },
  manifest: {
    name: 'Demo',
    version: '1.2.3',
    manifest_version: 2,
  },
  outdir: 'build',
  publicDir: 'static',
  minify: false,
  sourcemap: 'linked',
};
`,
      'src/background.ts': 'export {};\n',
      'src/popup/index.html': '<!doctype html><html></html>\n',
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.configPath).toBe(path.join(root, 'addonova.config.ts'));
    expect(config.root).toBe(root);
    expect(config.outdir).toBe(path.join(root, 'build'));
    expect(config.publicDir).toBe(path.join(root, 'static'));
    expect(config.mode).toBe('production');
    expect(config.minify).toBe(false);
    expect(config.sourcemap).toBe('linked');
    expect(config.manifest).toMatchObject({
      name: 'Demo',
      version: '1.2.3',
      manifest_version: 2,
    });
    expect(config.entrypoints).toEqual([
      {
        name: 'background',
        input: path.join(root, 'src/background.ts'),
        kind: 'script',
      },
      {
        name: 'popup',
        input: path.join(root, 'src/popup/index.html'),
        kind: 'html',
      },
    ]);
    expect(config.browsers).toEqual([
      {
        target: 'chrome',
        manifestVersion: 2,
        manifestOverrides: { action: { default_title: 'Demo' } },
      },
      {
        target: 'firefox',
        manifestVersion: 2,
        manifestOverrides: {},
      },
    ]);
  });

  it('merges global and per-browser defines without touching manifest overrides', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  define: {
    __DEV__: 'false',
    __VERSION__: JSON.stringify('1.0.0'),
  },
  browsers: {
    chrome: {
      define: {
        __DEV__: 'true',
        __BROWSER_EXTRA__: '"chrome"',
      },
      action: { default_title: 'Demo' },
    },
    firefox: {},
  },
};
`,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.define).toEqual({
      __DEV__: 'false',
      __VERSION__: '"1.0.0"',
    });
    expect(config.browsers).toEqual([
      {
        target: 'chrome',
        manifestVersion: 3,
        manifestOverrides: { action: { default_title: 'Demo' } },
        define: {
          __DEV__: 'true',
          __VERSION__: '"1.0.0"',
          __BROWSER_EXTRA__: '"chrome"',
        },
      },
      {
        target: 'firefox',
        manifestVersion: 3,
        manifestOverrides: {},
        define: {
          __DEV__: 'false',
          __VERSION__: '"1.0.0"',
        },
      },
    ]);
  });

  it('normalizes per-browser locales and keeps them out of manifest overrides', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  browsers: {
    chrome: { locales: ['en', 'bn', 'hi'], action: { default_title: 'Demo' } },
    firefox: { manifest_version: 2 },
  },
};
`,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.browsers).toEqual([
      {
        target: 'chrome',
        manifestVersion: 3,
        manifestOverrides: { action: { default_title: 'Demo' } },
        locales: ['en', 'bn', 'hi'],
      },
      {
        target: 'firefox',
        manifestVersion: 2,
        manifestOverrides: {},
      },
    ]);
  });

  it('filters locales independently per browser and dedupes/normalizes config', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  browsers: {
    chrome: { locales: ['en', 'en-US', 'en_us'] },
    opera: { locales: ['ko', 'ja'] },
  },
};
`,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.browsers[0]).toMatchObject({ target: 'chrome', locales: ['en', 'en-US'] });
    expect(config.browsers[1]).toMatchObject({ target: 'opera', locales: ['ko', 'ja'] });
  });

  it('rejects invalid browser locale config', async () => {
    const badShape = createProject({
      'addonova.config.ts': `export default { browsers: { chrome: { locales: 'en' } } };
`,
    });
    const badEmpty = createProject({
      'addonova.config.ts': `export default { browsers: { chrome: { locales: [] } } };
`,
    });
    const badCode = createProject({
      'addonova.config.ts': `export default { browsers: { chrome: { locales: ['en', 'bad locale'] } } };
`,
    });

    await expectConfigErrorAsync(() => resolveProjectConfig({ cwd: badShape }), 'ADDONOVA_CONFIG_BROWSER');
    await expectConfigErrorAsync(() => resolveProjectConfig({ cwd: badEmpty }), 'ADDONOVA_CONFIG_BROWSER');
    await expectConfigErrorAsync(() => resolveProjectConfig({ cwd: badCode }), 'ADDONOVA_CONFIG_BROWSER');
  });

  it('normalizes custom loader extensions', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  loader: { '.SVELTE': 'js', '.vue': 'js' },
};
`,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.loader).toEqual({ '.svelte': 'js', '.vue': 'js' });
  });

  it('rejects invalid loader configuration', async () => {
    const badShape = createProject({
      'addonova.config.ts': `export default { loader: true };\n`,
    });
    const badKey = createProject({
      'addonova.config.ts': `export default { loader: { svelte: 'js' } };\n`,
    });
    const badValue = createProject({
      'addonova.config.ts': `export default { loader: { '.svelte': 'nope' } };\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badShape }),
      'ADDONOVA_CONFIG_LOADER',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badKey }),
      'ADDONOVA_CONFIG_LOADER',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badValue }),
      'ADDONOVA_CONFIG_LOADER',
    );
  });

  it('rejects invalid define configuration', async () => {
    const badRootShape = createProject({
      'addonova.config.ts': `export default { define: true };\n`,
    });
    const badRootValue = createProject({
      'addonova.config.ts': `export default { define: { __DEV__: false } };\n`,
    });
    const badBrowserShape = createProject({
      'addonova.config.ts': `export default {
  browsers: { chrome: { define: [] } },
};\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badRootShape }),
      'ADDONOVA_CONFIG_DEFINE',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badRootValue }),
      'ADDONOVA_CONFIG_DEFINE',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badBrowserShape }),
      'ADDONOVA_CONFIG_DEFINE',
    );
  });

  it('finds the nearest config from a nested working directory', async () => {
    const root = createProject({
      'packages/app/addonova.config.json': JSON.stringify({
        entrypoints: ['src/one.ts', 'src/two.ts'],
      }),
      'packages/app/src/one.ts': 'export {};\n',
      'packages/app/src/two.ts': 'export {};\n',
    });
    const cwd = path.join(root, 'packages/app/src');

    expect(findConfigFile(cwd)).toBe(
      path.join(root, 'packages/app/addonova.config.json'),
    );

    const config = await resolveProjectConfig({ cwd });

    expect(config.root).toBe(path.join(root, 'packages/app'));
    expect(config.entrypoints.map((entrypoint) => entrypoint.name)).toEqual([
      'one',
      'two',
    ]);
    expect(config.browsers).toEqual([
      {
        target: 'chrome',
        manifestVersion: 3,
        manifestOverrides: {},
      },
    ]);
  });

  it('uses defaults when no config exists', async () => {
    const root = createProject({});

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.configPath).toBeNull();
    expect(config.root).toBe(root);
    expect(config.entrypoints).toEqual([]);
    expect(config.manifest).toEqual({});
    expect(config.outdir).toBe(path.join(root, 'dist'));
    expect(config.publicDir).toBe(path.join(root, 'public'));
    expect(config.mode).toBe('production');
    expect(config.minify).toBe(true);
    expect(config.sourcemap).toBe(false);
    expect(config.browserApi).toEqual({
      mode: 'external',
      packageName: '@addonova/browser',
      define: true,
    });
    expect(config.browsers).toEqual([
      {
        target: 'chrome',
        manifestVersion: 3,
        manifestOverrides: {},
      },
    ]);
  });

  it('applies CLI overrides and development defaults', async () => {
    const root = createProject({});

    const config = await resolveProjectConfig({
      cwd: root,
      defaultMode: 'development',
      overrides: {
        browsers: ['firefox'],
        manifestVersion: 2,
        mode: 'production',
        outdir: 'cli-output',
        minify: true,
        sourcemap: 'inline',
      },
    });

    expect(config.mode).toBe('production');
    expect(config.minify).toBe(true);
    expect(config.sourcemap).toBe('inline');
    expect(config.outdir).toBe(path.join(root, 'cli-output'));
    expect(config.browsers).toEqual([
      {
        target: 'firefox',
        manifestVersion: 2,
        manifestOverrides: {},
      },
    ]);
  });

  it('uses top-level manifestVersion as a default below explicit overrides', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
   manifestVersion: 2,
   manifest: { manifest_version: 3 },
   browsers: {
     chrome: {},
     firefox: { manifest_version: 3 },
     chromium: {},
   },
 };
 `,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.browsers).toEqual([
      { target: 'chrome', manifestVersion: 2, manifestOverrides: {} },
      { target: 'firefox', manifestVersion: 3, manifestOverrides: {} },
      { target: 'chromium', manifestVersion: 2, manifestOverrides: {} },
    ]);

    const overridden = await resolveProjectConfig({
      cwd: root,
      overrides: { manifestVersion: 3 },
    });

    expect(overridden.browsers.map((browser) => browser.manifestVersion)).toEqual([
      3, 3, 3,
    ]);
  });

  it('rejects MV2 for Opera and Naver', async () => {
    const operaRoot = createProject({
      'addonova.config.ts': `export default { browsers: ['opera'], manifestVersion: 2 };\n`,
    });
    const naverRoot = createProject({
      'addonova.config.ts': `export default { browsers: ['naver'], manifest: { manifest_version: 2 } };\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: operaRoot }),
      'ADDONOVA_CONFIG_MANIFEST',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: naverRoot }),
      'ADDONOVA_CONFIG_MANIFEST',
    );
  });

  it('normalizes native Windows separators in entrypoint paths', async () => {
    if (process.platform !== 'win32') {
      return;
    }

    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src\\\\background.ts' },
};
`,
      'src/background.ts': 'export {};\n',
    });
    const config = await resolveProjectConfig({ cwd: root });

    expect(config.entrypoints).toEqual([
      {
        name: 'background',
        input: path.join(root, 'src/background.ts'),
        kind: 'script',
      },
    ]);
  });

  it('normalizes browser API modes, packages, and CLI overrides', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  browserApi: {
    mode: 'bundle',
    package: '@addonova/browser',
    define: false,
  },
  browsers: ['chrome', 'firefox'],
};
`,
    });
    const config = await resolveProjectConfig({ cwd: root });

    expect(config.browserApi).toEqual({
      mode: 'bundle',
      packageName: '@addonova/browser',
      define: false,
    });

    const overridden = await resolveProjectConfig({
      cwd: root,
      overrides: { browserApi: 'external' },
    });

    expect(overridden.browserApi).toEqual({
      mode: 'external',
      packageName: '@addonova/browser',
      define: false,
    });
  });

  it('rejects invalid browser API configuration', async () => {
    const badMode = createProject({
      'addonova.config.ts': `export default { browserApi: 'inline' };\n`,
    });
    const badPackage = createProject({
      'addonova.config.ts': `export default { browserApi: { package: '' } };\n`,
    });
    const badDefine = createProject({
      'addonova.config.ts': `export default { browserApi: { define: 'yes' } };\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badMode }),
      'ADDONOVA_CONFIG_BROWSER_API',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badPackage }),
      'ADDONOVA_CONFIG_BROWSER_API',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badDefine }),
      'ADDONOVA_CONFIG_BROWSER_API',
    );
  });

  it('defaults removeComments to false and accepts an explicit value', async () => {
    const defaultRoot = createProject({});
    const enabledRoot = createProject({
      'addonova.config.ts': `export default { removeComments: true };\n`,
    });

    expect((await resolveProjectConfig({ cwd: defaultRoot })).removeComments).toBe(
      false,
    );
    expect((await resolveProjectConfig({ cwd: enabledRoot })).removeComments).toBe(
      true,
    );
  });

  it('rejects invalid removeComments configuration', async () => {
    const root = createProject({
      'addonova.config.ts': `export default { removeComments: 'yes' };\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: root }),
      'ADDONOVA_CONFIG_INVALID',
    );
  });

  it('rejects invalid icon configuration', async () => {
    const badShape = createProject({
      'addonova.config.ts': `export default { icons: true };\n`,
    });
    const badConvert = createProject({
      'addonova.config.ts': `export default { icons: { convertSvg: 'yes' } };\n`,
    });
    const badSizes = createProject({
      'addonova.config.ts': `export default { icons: { sizes: [0, 32] } };\n`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badShape }),
      'ADDONOVA_CONFIG_ICONS',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badConvert }),
      'ADDONOVA_CONFIG_ICONS',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: badSizes }),
      'ADDONOVA_CONFIG_ICONS',
    );
  });

  it('normalizes icon configuration with defaults and deduped sizes', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  icons: { sizes: [64, 32, 32, 128] },
};
`,
    });

    const config = await resolveProjectConfig({ cwd: root });

    expect(config.icons).toEqual({ convertSvg: true, sizes: [32, 64, 128] });
  });

  it('rejects an explicit config path that does not exist', () => {
    const root = createProject({});

    expectConfigError(
      () => findConfigFile(root, 'missing.config.ts'),
      'ADDONOVA_CONFIG_NOT_FOUND',
    );
  });

  it('rejects invalid manifest versions', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  manifest: { manifest_version: 4 },
};
`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: root }),
      'ADDONOVA_CONFIG_MANIFEST',
    );
  });

  it('rejects duplicate entrypoint names and missing files', async () => {
    const duplicateRoot = createProject({
      'addonova.config.ts': `export default {
  entrypoints: ['src/one/background.ts', 'src/two/background.ts'],
};
`,
      'src/one/background.ts': 'export {};\n',
      'src/two/background.ts': 'export {};\n',
    });
    const missingRoot = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/missing.ts' },
};
`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: duplicateRoot }),
      'ADDONOVA_CONFIG_DUPLICATE_ENTRYPOINT',
    );
    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: missingRoot }),
      'ADDONOVA_CONFIG_ENTRYPOINT_MISSING',
    );
  });

  it('rejects unsupported browsers', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  browsers: ['safari'],
};
`,
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: root }),
      'ADDONOVA_CONFIG_BROWSER',
    );
  });

  it('reports config syntax and runtime load failures', async () => {
    const root = createProject({
      'addonova.config.ts': 'export default {',
    });

    await expectConfigErrorAsync(
      () => resolveProjectConfig({ cwd: root }),
      'ADDONOVA_CONFIG_LOAD_FAILED',
    );
  });
});

function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'addonova-config-'));
  tempDirs.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents, 'utf8');
  }

  return root;
}

function expectConfigError(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expectAddonovaError(error, code);
    return;
  }

  throw new Error(`Expected a ${code} error.`);
}

async function expectConfigErrorAsync(
  action: () => Promise<unknown>,
  code: string,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    expectAddonovaError(error, code);
    return;
  }

  throw new Error(`Expected a ${code} error.`);
}

function expectAddonovaError(error: unknown, code: string): void {
  expect(error).toBeInstanceOf(AddonovaError);
  expect((error as AddonovaError).diagnostic.code).toBe(code);
}
