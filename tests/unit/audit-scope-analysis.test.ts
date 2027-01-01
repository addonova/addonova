import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { AuditParser } from '../../src/audit/parser/parser.ts';
import { analyzeScope } from '../../src/audit/parser/scope-analysis.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function analyzeSource(source: string, name = 'a.js') {
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-scope-'));
  tempDirs.push(directory);
  const parser = new AuditParser();
  try {
    const [file] = parser.parseFiles([{ filePath: path.join(directory, name), text: source }]);
    if (file === undefined) {
      throw new Error('Failed to parse source.');
    }
    return analyzeScope(file);
  } finally {
    parser.dispose();
  }
}

describe('audit scope analysis', () => {
  it('resolves references from nested closures and callbacks to outer bindings', () => {
    const analysis = analyzeSource(`
const $ = (selector) => selector;
function setup() {
  onReady(() => {
    $('#volume').classList.add('ready');
  });
}
    `);
    const dollar = analysis.bindings.find((binding) => binding.name === '$');
    expect(dollar).toMatchObject({ name: '$', kind: 'variable', isTypeOnly: false });
    expect(analysis.isUsed(dollar!)).toBe(true);
    expect(analysis.references.some((ref) => ref.name === '$')).toBe(true);
  });

  it('respects nested block scopes and shadowing', () => {
    const analysis = analyzeSource(`
const value = 1;
const unused = 2;
function inner() {
  const value = 3;
  return value;
}
{
  const unused = 4;
  console.log(unused);
}
    `);
    const byName = (name: string) => analysis.bindings.filter((binding) => binding.name === name);
    const values = byName('value');
    const unused = byName('unused');
    expect(values.length).toBe(2);
    expect(analysis.isUsed(values[0]!)).toBe(false);
    expect(analysis.isUsed(values[1]!)).toBe(true);
    expect(unused.length).toBe(2);
    expect(analysis.isUsed(unused[0]!)).toBe(false);
    expect(analysis.isUsed(unused[1]!)).toBe(true);
  });

  it('records destructured local names without treating property names or defaults as bindings', () => {
    const analysis = analyzeSource(`
const { prop: local = fallback, [key]: computed, ...rest } = source;
use(local, computed, rest, fallback, key);
    `);
    expect(analysis.bindings.map((binding) => binding.name)).toEqual(['local', 'computed', 'rest']);
    expect(analysis.bindings.every((binding) => analysis.isUsed(binding))).toBe(true);
  });

  it('tracks import bindings, aliases, module specifiers, and type-only specifiers', () => {
    const analysis = analyzeSource(`
import $, { alpha as beta, type OnlyType } from './lib.js';
import * as ns from './ns.js';
export { beta };
console.log($('#x'), ns.value);
    `);
    const imports = analysis.bindings.filter((binding) => binding.kind === 'import');
    expect(imports.map((binding) => [binding.name, binding.isTypeOnly, binding.moduleSpecifier])).toEqual([
      ['$', false, './lib.js'],
      ['beta', false, './lib.js'],
      ['OnlyType', true, './lib.js'],
      ['ns', false, './ns.js'],
    ]);
    expect(imports.map((binding) => analysis.isUsed(binding))).toEqual([true, true, false, true]);
  });

  it('tracks parameters, catch bindings, and for-loop bindings in their own scopes', () => {
    const analysis = analyzeSource(`
function handle({ payload }, extra = fallback) {
  for (const item of payload) {
    try { use(item, extra); } catch (error) { report(error); }
  }
}
handle({ payload: [] });
    `);
    const byName = (name: string) => analysis.bindings.find((binding) => binding.name === name);
    expect(byName('payload')?.kind).toBe('parameter');
    expect(byName('extra')?.kind).toBe('parameter');
    expect(byName('item')?.kind).toBe('variable');
    expect(byName('error')?.kind).toBe('catch');
    expect(analysis.bindings.every((binding) => analysis.isUsed(binding))).toBe(true);
  });

  it('registers switch case declarations in the switch scope', () => {
    const analysis = analyzeSource(`
switch (mode) {
  case 'a': {
    const value = 1;
    use(value);
    break;
  }
  case 'b':
    const unused = 2;
    break;
}
    `);
    const value = analysis.bindings.find((binding) => binding.name === 'value');
    const unused = analysis.bindings.find((binding) => binding.name === 'unused');
    expect(value?.kind).toBe('variable');
    expect(analysis.isUsed(value!)).toBe(true);
    expect(unused?.kind).toBe('variable');
    expect(analysis.isUsed(unused!)).toBe(false);
  });
});
