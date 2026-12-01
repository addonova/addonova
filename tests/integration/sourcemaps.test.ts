import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { buildProject } from '../../src/core/build.ts';
import { resolveProjectConfig } from '../../src/core/config.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('development source maps', () => {
  it('emits source maps and keeps development output readable', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: { name: 'Sourcemap Demo', version: '1.0.0' },
};
`,
      'src/background.ts': `/* development-comment */
const message = 'sourcemap-marker';
console.log(message);
`,
    });
    const config = await resolveProjectConfig({
      cwd: root,
      defaultMode: 'development',
    });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one development build report.');
    }

    const outputs = report.result.outputs.map((output) =>
      path.relative(report.outdir, output.path).split(path.sep).join('/'),
    );
    const background = readFileSync(
      path.join(report.outdir, 'background.js'),
      'utf8',
    );

    expect(report.result.success).toBe(true);
    expect(outputs.some((file) => file.endsWith('.map'))).toBe(true);
    expect(background).toContain('sourcemap-marker');
    expect(background).toContain('sourceMappingURL=background.js.map');
    expect(background.split('\n').length).toBeGreaterThan(2);
  }, 30_000);

  it('removes generated path comments and updates source map lines', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: {
    background: 'src/background.ts',
    popup: 'src/popup/index.html',
  },
  manifest: { name: 'Comment Removal Demo', version: '1.0.0' },
  minify: false,
  removeComments: true,
  sourcemap: true,
};
`,
      'src/shared.ts': `export const marker = 'shared-marker';\n`,
      'src/background.ts': `// authored-comment
import { marker } from './shared';
console.log(marker);
`,
      'src/popup/index.html': `<!doctype html>
<html>
  <head><link rel="stylesheet" href="./style.css" /></head>
  <body></body>
</html>
`,
      'src/popup/style.css': `/* authored-css-comment */
body { color: red; }
`,
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one build report.');
    }

    const background = readFileSync(
      path.join(report.outdir, 'background.js'),
      'utf8',
    );
    const cssOutput = report.result.outputs.find((output) =>
      output.path.endsWith('.css'),
    );

    expect(cssOutput).toBeDefined();

    if (cssOutput === undefined) {
      throw new Error('Expected one CSS output.');
    }

    const css = readFileSync(cssOutput.path, 'utf8');
    const map = JSON.parse(
      readFileSync(path.join(report.outdir, 'background.js.map'), 'utf8'),
    ) as { mappings: string };

    expect(background).toContain('shared-marker');
    expect(background).not.toMatch(/\/\/ (?:src|node_modules)[\\/]/);
    expect(css).toContain('body {');
    expect(css).not.toContain('/* src/');
    const generatedCode = background
      .replace(/\/\/# sourceMappingURL=.*$/m, '')
      .replace(/\n+$/, '');

    expect(map.mappings.split(';').length).toBe(
      generatedCode.split('\n').length,
    );
  }, 30_000);

  it('emits source maps when enabled by configuration in production', async () => {
    const root = createProject({
      'addonova.config.ts': `export default {
  entrypoints: { background: 'src/background.ts' },
  manifest: { name: 'Sourcemap Config Demo', version: '1.0.0' },
  sourcemap: true,
};
`,
      'src/background.ts': `console.log('configured-sourcemap');\n`,
    });
    const config = await resolveProjectConfig({ cwd: root });
    const reports = await buildProject(config);
    const report = reports[0];

    expect(report).toBeDefined();

    if (report === undefined) {
      throw new Error('Expected one configured-sourcemap build report.');
    }

    const outputs = report.result.outputs.map((output) =>
      path.relative(report.outdir, output.path).split(path.sep).join('/'),
    );
    const background = readFileSync(
      path.join(report.outdir, 'background.js'),
      'utf8',
    );

    expect(report.result.success).toBe(true);
    expect(config.mode).toBe('production');
    expect(outputs).toContain('background.js.map');
    expect(background).toContain('sourceMappingURL=background.js.map');
  }, 30_000);
});

function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'addonova-sourcemap-'));
  tempDirs.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents, 'utf8');
  }

  return root;
}
