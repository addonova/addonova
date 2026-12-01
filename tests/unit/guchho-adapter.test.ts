import { describe, expect, it } from '@guchho/test';

import {
  guchhoAdapter,
  stripModulePathComments,
  toGuchhoOptions,
} from '../../src/bundler/guchho.ts';
import { AddonovaError } from '../../src/core/errors.ts';

const baseInput = {
  root: 'C:\\project',
  outdir: 'C:\\project\\dist\\chrome',
  mode: 'production' as const,
  entrypoints: [
    {
      name: 'background',
      input: 'C:\\project\\src\\background.ts',
      output: 'background',
      kind: 'script' as const,
    },
  ],
};

describe('guchho adapter', () => {
  it('reports the installed Guchho version', () => {
    expect(guchhoAdapter.name).toBe('guchho');
    expect(guchhoAdapter.version).toBe('1.1.0');
  });

  it('maps Addonova build options to Guchho defaults', () => {
    const options = toGuchhoOptions(baseInput);

    expect(options).toMatchObject({
      absWorkingDir: baseInput.root,
      outdir: baseInput.outdir,
      entrypoints: [
        {
          in: 'C:\\project\\src\\background.ts',
          out: 'background',
        },
      ],
      format: 'iife',
      platform: 'browser',
      bundle: true,
      splitting: false,
      treeShaking: true,
      minify: true,
      minifyHtml: true,
      metafile: true,
      allowOverwrite: true,
      external: [],
    });
  });

  it('preserves explicit build settings and adds externals', () => {
    const options = toGuchhoOptions({
      ...baseInput,
      mode: 'development',
      format: 'esm',
      bundle: false,
      splitting: true,
      treeShaking: false,
      minify: false,
      minifyHtml: false,
      metafile: false,
      sourcemap: 'inline',
      target: ['chrome120', 'firefox120'],
      define: { DEBUG: 'true' },
      alias: { '@': 'C:\\project\\src' },
      external: ['lodash'],
      loader: { '.txt': 'text' },
    });

    expect(options).toMatchObject({
      format: 'esm',
      bundle: false,
      splitting: true,
      treeShaking: false,
      minify: false,
      minifyHtml: false,
      metafile: false,
      sourcemap: 'inline',
      target: ['chrome120', 'firefox120'],
      define: { DEBUG: 'true' },
      alias: { '@': 'C:\\project\\src' },
      external: ['lodash'],
      loader: { '.txt': 'text' },
    });
  });

  it('forwards the in-memory write flag', () => {
    expect(toGuchhoOptions({ ...baseInput, write: false }).write).toBe(false);
    expect(toGuchhoOptions(baseInput).write).toBeUndefined();
  });

  it('strips generated JavaScript path comments and records their lines', () => {
    const result = stripModulePathComments(
      '// preserved by the author\n  // node_modules/pkg/index.js\nconst value = 1;\n',
      'js',
    );

    expect(result.code).toBe(
      '// preserved by the author\nconst value = 1;\n',
    );
    expect([...result.removedLines]).toEqual([2]);
  });

  it('strips generated CSS path comments and records their lines', () => {
    const result = stripModulePathComments(
      '/* src/entrypoints/popup/style.css */\n/* preserved by the author */\nbody {}\n',
      'css',
    );

    expect(result.code).toBe('/* preserved by the author */\nbody {}\n');
    expect([...result.removedLines]).toEqual([1]);
  });

  it('rejects builds without entrypoints', async () => {
    await expect(
      guchhoAdapter.build({
        ...baseInput,
        entrypoints: [],
      }),
    ).rejects.toMatchObject({
      code: 'ADDONOVA_BUNDLER_NO_ENTRYPOINTS',
    });
  });

  it('rejects duplicate output names', async () => {
    await expect(
      guchhoAdapter.build({
        ...baseInput,
        entrypoints: [
          ...baseInput.entrypoints,
          {
            name: 'background-two',
            input: 'C:\\project\\src\\background-two.ts',
            output: 'Background',
            kind: 'script',
          },
        ],
      }),
    ).rejects.toBeInstanceOf(AddonovaError);
  });
});
