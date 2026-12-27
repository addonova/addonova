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

import type {
  BundlerAdapter,
  BundlerBuildInput,
  BundlerBuildResult,
} from '../../src/bundler/adapter.ts';
import { buildProject } from '../../src/core/build.ts';
import { resolveProjectConfig } from '../../src/core/config.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('project build', () => {
  it('builds extension assets through the real Guchho adapter', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: {
    background: 'src/background.ts',
    popup: 'src/popup/index.html',
  },
  publicDir: 'public',
  manifest: {
    name: 'Build Demo',
    version: '1.0.0',
    background: { service_worker: 'background.js' },
    action: {
      default_popup: 'popup.html',
      default_icon: 'icons/icon.svg',
    },
    icons: { '16': 'icons/icon.svg' },
  },
  minify: false,
};
`,
      'src/shared.ts': `export const message = 'shared-module-inlined';\n`,
      'src/data.json': `{ "value": "json-module-inlined" }\n`,
      'src/background.ts': `import { message } from './shared';\nimport data from './data.json';\nconsole.log(message, data.value);\n`,
      'src/assets/logo.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>\n',
      'src/popup/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="stylesheet" href="./style.css" />
    <title>Build Demo</title>
  </head>
  <body>
    <img id="logo" alt="Demo" />
    <script type="module" src="./popup.ts"></script>
  </body>
</html>
`,
      'src/popup/popup.ts': `import logoUrl from '../assets/logo.svg';\nconst logo = document.getElementById('logo');\nif (logo instanceof HTMLImageElement) logo.src = logoUrl;\n`,
      'src/popup/style.css': 'body { color: red; }\n',
      'public/icons/icon.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>\n',
    });
    const config = await resolveProjectConfig({ cwd: root });

    const reports = await buildProject(config, {
      transforms: [
        {
          name: 'test-transform',
          include: (id) => id.endsWith('background.ts'),
          transform: (code) =>
            `${code}\nconsole.log('transformed-background');\n`,
        },
      ],
    });

    expect(reports).toHaveLength(1);

    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one build report.');
    }

    const { result, outdir } = report;
    const outputs = result.outputs
      .map((output) =>
        path.relative(outdir, output.path).split(path.sep).join('/'),
      )
      .sort();

    expect(report.browser.target).toBe('chrome');
    expect(report.browser.manifestVersion).toBe(3);
    expect(outdir).toBe(path.join(root, 'dist/chrome'));
    expect(result.success).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.duration).toBeGreaterThanOrEqual(0);
    expect(result.metafile).toBeDefined();
    expect(result.inputs.length).toBeGreaterThan(0);
    expect(outputs).toContain('background.js');
    expect(outputs).toContain('popup.html');
    expect(hasAsset(outputs, '.js')).toBe(true);
    expect(hasAsset(outputs, '.css')).toBe(true);
    expect(hasAsset(outputs, '.svg')).toBe(true);
    expect(existsSync(path.join(outdir, 'icons/icon.svg'))).toBe(true);
    expect(existsSync(path.join(outdir, 'manifest.json'))).toBe(true);
    expect(report.manifestPath).toBe(path.join(outdir, 'manifest.json'));
    expect(
      report.manifestDiagnostics.filter((item) => item.severity !== 'info'),
    ).toEqual([]);

    const manifest = JSON.parse(
      readFileSync(path.join(outdir, 'manifest.json'), 'utf8'),
    ) as Record<string, unknown>;
    const background = readFileSync(path.join(outdir, 'background.js'), 'utf8');
    const popup = readFileSync(path.join(outdir, 'popup.html'), 'utf8');

    expect(manifest).toMatchObject({
      manifest_version: 3,
      name: 'Build Demo',
      version: '1.0.0',
      background: { service_worker: 'background.js' },
      action: { default_popup: 'popup.html' },
    });

    expect(background).toContain('shared-module-inlined');
    expect(background).toContain('json-module-inlined');
    expect(background).toContain('transformed-background');
    expect(popup).toMatch(/assets\/[^"]+\.js/);
    expect(popup).toMatch(/assets\/[^"]+\.css/);
  }, 30_000);

  it('generates browser-specific manifests for every supported target', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  publicDir: 'public',
  manifest: {
    name: 'Targets Demo',
    version: '1.0.0',
    action: { default_icon: { '16': 'icon.svg' } },
  },
  browsers: {
    chrome: {
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      action: { default_title: 'Chrome' },
    },
    chromium: {
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      action: { default_title: 'Chromium' },
    },
    edge: {
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      action: { default_title: 'Edge' },
    },
    firefox: {
      manifest_version: 3,
      background: { scripts: ['background.js'] },
      action: { default_title: 'Firefox' },
      browser_specific_settings: { gecko: { id: 'demo@example.com' } },
    },
    opera: {
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      action: { default_title: 'Opera' },
    },
    naver: {
      manifest_version: 3,
      background: { service_worker: 'background.js' },
      action: { default_title: 'Naver' },
    },
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'public/icon.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>\n',
    });
    const config = await resolveProjectConfig({ cwd: root });

    const reports = await buildProject(config);

    expect(reports.map((report) => report.browser.target)).toEqual([
      'chrome',
      'chromium',
      'edge',
      'firefox',
      'opera',
      'naver',
    ]);

    for (const report of reports) {
      const { target } = report.browser;
      const expectedOutdir = path.join(root, 'dist', target);

      expect(report.result.success).toBe(true);
      expect(report.result.errors).toEqual([]);
      expect(
        report.manifestDiagnostics.filter((item) => item.severity !== 'info'),
      ).toEqual([]);
      expect(report.outdir).toBe(expectedOutdir);
      expect(report.manifestPath).toBe(path.join(expectedOutdir, 'manifest.json'));
      expect(existsSync(path.join(expectedOutdir, 'background.js'))).toBe(true);
      expect(existsSync(path.join(expectedOutdir, 'icon.svg'))).toBe(true);

      const manifest = JSON.parse(
        readFileSync(path.join(expectedOutdir, 'manifest.json'), 'utf8'),
      ) as Record<string, unknown>;
      const action = manifest.action as Record<string, unknown>;

      expect(manifest.manifest_version).toBe(3);
      expect(manifest.name).toBe('Targets Demo');
      expect(action.default_title).toBe(
        target.charAt(0).toUpperCase() + target.slice(1),
      );
      expect(action.default_icon).toEqual({ '16': 'icon-16.png' });

      if (target === 'firefox') {
        expect(manifest.background).toEqual({ scripts: ['background.js'] });
        expect(manifest.browser_specific_settings).toEqual({
          gecko: { id: 'demo@example.com' },
        });
      } else {
        expect(manifest.background).toEqual({
          service_worker: 'background.js',
        });
      }
    }
  }, 60_000);

  it('maps Guchho build failures to diagnostics', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
};
`,
      'src/background.ts': 'const = ;\n',
    });
    const config = await resolveProjectConfig({ cwd: root });

    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one build report.');
    }

    expect(report.result.success).toBe(false);
    expect(report.result.errors.length).toBeGreaterThan(0);
    expect(report.result.errors[0]).toMatchObject({
      code: 'ADDONOVA_BUNDLER_ERROR',
      severity: 'error',
    });
    expect(report.result.errors[0]?.message).not.toBe('');
  }, 30_000);

  it('minifies production output', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: {
    background: 'src/background.ts',
    popup: 'src/popup.html',
  },
  manifest: { name: 'Optimized Demo', version: '1.0.0' },
};
`,
      'src/background.ts': `/* production-comment */
const message = 'production-marker';
console.log(message);
`,
      'src/popup.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="stylesheet" href="./popup.css" />
  </head>
  <body>
    <p>Popup</p>
  </body>
</html>
`,
      'src/popup.css': `body {
  color: red;
  background: white;
}
`,
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one production build report.');
    }

    const outputs = report.result.outputs.map((output) =>
      path.relative(report.outdir, output.path).split(path.sep).join('/'),
    );
    const background = readFileSync(
      path.join(report.outdir, 'background.js'),
      'utf8',
    );
    const cssFile = outputs.find((file) => file.endsWith('.css'));

    expect(report.result.success).toBe(true);
    expect(outputs.some((file) => file.endsWith('.map'))).toBe(false);
    expect(background).toContain('production-marker');
    expect(background).not.toContain('production-comment');

    expect(cssFile).toBeDefined();

    if (cssFile === undefined) {
      throw new Error('Expected a CSS asset.');
    }

    const css = readFileSync(path.join(report.outdir, cssFile), 'utf8');

    expect(css.trim()).toContain('body{');
    expect(css.trim()).not.toContain('\n');
  }, 60_000);

  it('supports repeated builds across Guchho service restarts', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: { name: 'Repeated Build Demo', version: '1.0.0' },
  minify: false,
};
`,
      'src/background.ts': 'console.log("repeat-v1");\n',
    });
    const config = await resolveProjectConfig({ cwd: root });
    const firstReports = await buildProject(config);
    const first = firstReports[0];

    expect(first).toBeDefined();

    if (first === undefined) {
      throw new Error('Expected the first repeated build report.');
    }

    const backgroundPath = path.join(first.outdir, 'background.js');

    expect(first.result.success).toBe(true);
    expect(readFileSync(backgroundPath, 'utf8')).toContain('repeat-v1');

    writeFileSync(
      path.join(root, 'src/background.ts'),
      'console.log("repeat-v2");\n',
      'utf8',
    );

    const secondReports = await buildProject(config);
    const second = secondReports[0];

    expect(second).toBeDefined();

    if (second === undefined) {
      throw new Error('Expected the second repeated build report.');
    }

    expect(second.result.success).toBe(true);
    expect(second.result.errors).toEqual([]);
    expect(second.outdir).toBe(first.outdir);
    expect(existsSync(path.join(second.outdir, 'manifest.json'))).toBe(true);
    expect(readFileSync(backgroundPath, 'utf8')).toContain('repeat-v2');
    expect(readFileSync(backgroundPath, 'utf8')).not.toContain('repeat-v1');
  }, 60_000);

  it('tree-shakes unused exports in production without minification', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: { name: 'Tree Shaking Demo', version: '1.0.0' },
  minify: false,
};
`,
      'src/util.ts': `export function used() { return 'tree-used'; }\nexport function unused() { return 'tree-unused'; }\n`,
      'src/background.ts': `import { used } from './util';\nconsole.log(used());\n`,
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one production build report.');
    }

    const background = readFileSync(
      path.join(report.outdir, 'background.js'),
      'utf8',
    );

    expect(config.mode).toBe('production');
    expect(report.result.success).toBe(true);
    expect(background).toContain('tree-used');
    expect(background).not.toContain('tree-unused');
  }, 30_000);

  it('generates localized messages from flat src/_locales sources', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: {
    name: '__MSG_app_name__',
    description: '__MSG_app_description__',
    version: '1.0.0',
    default_locale: 'en',
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'src/_locales/en.i18n': '@app_name\nLocalized Demo\n\n@app_description\nEnglish description.\n',
      'src/_locales/hi.i18n': '@app_name\nस्थानीय डेमो\n\n@app_description\nहिन्दी विवरण।\n',
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one localized build report.');
    }

    expect(report.result.success).toBe(true);
    expect(report.manifestDiagnostics).toEqual([]);

    const manifest = JSON.parse(
      readFileSync(path.join(report.outdir, 'manifest.json'), 'utf8'),
    ) as Record<string, unknown>;

    expect(manifest).toMatchObject({
      name: '__MSG_app_name__',
      description: '__MSG_app_description__',
      default_locale: 'en',
    });
    expect(
      JSON.parse(
        readFileSync(
          path.join(report.outdir, '_locales/en/messages.json'),
          'utf8',
        ),
      ),
    ).toEqual({
      app_name: { message: 'Localized Demo' },
      app_description: { message: 'English description.' },
    });
    expect(
      JSON.parse(
        readFileSync(
          path.join(report.outdir, '_locales/hi/messages.json'),
          'utf8',
        ),
      ),
    ).toEqual({
      app_name: { message: 'स्थानीय डेमो' },
      app_description: { message: 'हिन्दी विवरण।' },
    });
  }, 30_000);

  it('copies and validates standard public _locales messages', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: {
    name: '__MSG_app_name__',
    version: '1.0.0',
    default_locale: 'en',
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'public/_locales/en/messages.json': JSON.stringify({
        app_name: { message: 'Public Demo' },
      }),
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one public localization build report.');
    }

    expect(report.result.success).toBe(true);
    expect(report.manifestDiagnostics).toEqual([]);
    expect(
      existsSync(path.join(report.outdir, '_locales/en/messages.json')),
    ).toBe(true);
  }, 30_000);

  it('filters locales independently per browser', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  browsers: {
    chrome: { manifest_version: 3, locales: ['en', 'bn'] },
    firefox: { manifest_version: 2, locales: ['en', 'hi'] },
  },
  manifest: {
    name: '__MSG_app_name__',
    version: '1.0.0',
    default_locale: 'en',
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'src/_locales/en.i18n': '@app_name\nDemo\n',
      'src/_locales/bn.i18n': '@app_name\nডেমো\n',
      'src/_locales/hi.i18n': '@app_name\nडেমो\n',
      'public/_locales/ko/messages.json': JSON.stringify({ app_name: { message: '데모' } }),
    });

    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);

    expect(reports.map((r) => r.browser.target)).toEqual(['chrome', 'firefox']);

    const chrome = reports.find((r) => r.browser.target === 'chrome');
    const firefox = reports.find((r) => r.browser.target === 'firefox');
    if (!chrome || !firefox) throw new Error('missing reports');

    expect(existsSync(path.join(chrome.outdir, '_locales/en/messages.json'))).toBe(true);
    expect(existsSync(path.join(chrome.outdir, '_locales/bn/messages.json'))).toBe(true);
    expect(existsSync(path.join(chrome.outdir, '_locales/hi/messages.json'))).toBe(false);
    expect(existsSync(path.join(chrome.outdir, '_locales/ko/messages.json'))).toBe(false);

    expect(existsSync(path.join(firefox.outdir, '_locales/en/messages.json'))).toBe(true);
    expect(existsSync(path.join(firefox.outdir, '_locales/hi/messages.json'))).toBe(true);
    expect(existsSync(path.join(firefox.outdir, '_locales/bn/messages.json'))).toBe(false);
    expect(existsSync(path.join(firefox.outdir, '_locales/ko/messages.json'))).toBe(false);
  }, 30_000);

  it('warns for non-default locale problems but fails for default problems', async () => {
    const warningRoot = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: {
    name: '__MSG_app_name__',
    version: '1.0.0',
    default_locale: 'en',
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'src/_locales/en.i18n': '@app_name\nDefault Demo\n',
      'src/_locales/hi.i18n': '@app_name\n',
    });
    const warningConfig = await resolveProjectConfig({ cwd: warningRoot });
    const warningReports = await buildProject(warningConfig);
    const warningReport = warningReports[0];

    expect(warningReport).toBeDefined();

    if (warningReport === undefined) {
      throw new Error('Expected a warning build report.');
    }

    expect(warningReport.result.success).toBe(true);
    expect(warningReport.manifestPath).not.toBeNull();
    expect(
      warningReport.manifestDiagnostics.some(
        (diagnostic) => diagnostic.severity === 'warning',
      ),
    ).toBe(true);

    const errorRoot = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: {
    name: '__MSG_app_name__',
    version: '1.0.0',
    default_locale: 'en',
  },
  minify: false,
};
`,
      'src/background.ts': 'export {};\n',
      'src/_locales/en.i18n': '@app_name\n',
    });
    const errorConfig = await resolveProjectConfig({ cwd: errorRoot });
    const errorReports = await buildProject(errorConfig);
    const errorReport = errorReports[0];

    expect(errorReport).toBeDefined();

    if (errorReport === undefined) {
      throw new Error('Expected an error build report.');
    }

    expect(errorReport.manifestPath).toBeNull();
    expect(
      errorReport.manifestDiagnostics.some(
        (diagnostic) => diagnostic.severity === 'error',
      ),
    ).toBe(true);
  }, 60_000);

  it('builds targets in parallel but reports them in config order', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
   entrypoints: { background: 'src/background.ts' },
   browsers: ['chrome', 'firefox', 'edge'],
 };
 `,
      'src/background.ts': 'export {};\n',
    });
    const config = await resolveProjectConfig({ cwd: root });
    let releaseFirst: () => void = () => {};
    const firstBuild = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    let observedConcurrency = false;
    const adapter: BundlerAdapter = {
      name: 'test-adapter',
      version: '1.0.0',
      async build(input) {
        calls += 1;

        if (calls === 1) {
          await firstBuild;
        }

        if (calls === 2) {
          observedConcurrency = true;
          releaseFirst();
        }

        return createEmptyResult(input);
      },
    };

    const reports = await buildProject(config, {
      adapter,
      dispose: false,
    });

    expect(observedConcurrency).toBe(true);
    expect(reports.map((report) => report.browser.target)).toEqual([
      'chrome',
      'firefox',
      'edge',
    ]);
  });

  it('isolates plugin diagnostics between parallel targets', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
   entrypoints: { background: 'src/background.ts' },
   browsers: ['chrome', 'firefox'],
   plugins: [{
     name: 'target-plugin',
     transform(_code, id) {
       if (id.includes('chrome')) throw new Error('chrome transform failed');
       return null;
     },
   }],
 };
 `,
      'src/background.ts': 'export {};\n',
    });
    const config = await resolveProjectConfig({ cwd: root });
    const adapter: BundlerAdapter = {
      name: 'test-adapter',
      version: '1.0.0',
      async build(input) {
        for (const transform of input.transforms ?? []) {
          try {
            await transform.transform('', input.outdir);
          } catch {
            continue;
          }
        }

        return createEmptyResult(input);
      },
    };

    const reports = await buildProject(config, {
      adapter,
      dispose: false,
    });

    expect(reports.map((report) => report.browser.target)).toEqual([
      'chrome',
      'firefox',
    ]);
    expect(reports[0]?.result.success).toBe(false);
    expect(reports[0]?.result.errors[0]?.code).toBe(
      'ADDONOVA_PLUGIN_TRANSFORM_FAILED',
    );
    expect(reports[1]?.result.success).toBe(true);
    expect(reports[1]?.result.errors).toEqual([]);
  });
});

function createEmptyResult(input: BundlerBuildInput): BundlerBuildResult {
  return {
    success: true,
    duration: 0,
    outputs: input.entrypoints.map((entrypoint) => ({
      path: path.join(input.outdir, entrypoint.output),
      size: 0,
    })),
    inputs: [],
    errors: [],
    warnings: [],
  };
}

function hasAsset(outputs: readonly string[], extension: string): boolean {
  return outputs.some(
    (file) =>
      file.startsWith('assets/') && file.endsWith(extension),
  );
}

function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'addonova-build-'));
  tempDirs.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents, 'utf8');
  }

  return root;
}
