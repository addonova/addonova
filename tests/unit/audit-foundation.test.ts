import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { AuditParser, isAuditSourceFile } from '../../src/audit/parser/parser.ts';
import { parseSuppressions, SuppressionIndex } from '../../src/audit/engine/suppression.ts';
import { resolveAuditConfig } from '../../src/audit/config/loader.ts';
import { validateAuditConfig } from '../../src/audit/config/schema.ts';
import { createRuleRegistry } from '../../src/audit/engine/rule-registry.ts';
import { runRulesOnFile } from '../../src/audit/engine/rule-runner.ts';
import { formatCompactReport } from '../../src/audit/reporters/compact.ts';
import { formatJsonReport } from '../../src/audit/reporters/json.ts';
import { formatSarifReport } from '../../src/audit/reporters/sarif.ts';
import { formatStylishReport } from '../../src/audit/reporters/stylish.ts';
import { createCliStyle } from '../../src/cli/style.ts';
import { parseArgs } from '../../src/cli/args.ts';
import { runCli } from '../../src/cli/run.ts';
import type { CliIo } from '../../src/cli/command.ts';
import type { AuditRule } from '../../src/audit/types.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function createTempDir(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-audit-'));
  tempDirs.push(directory);
  return directory;
}

function createIo(cwd: string): {
  io: CliIo;
  stdout(): string;
  stderr(): string;
} {
  let out = '';
  let err = '';
  return {
    io: {
      cwd,
      stdout: { write(chunk: string) { out += chunk; return true; } },
      stderr: { write(chunk: string) { err += chunk; return true; } },
    },
    stdout: () => out,
    stderr: () => err,
  };
}

describe('audit parser', () => {
  it('recognizes supported source extensions', () => {
    expect(isAuditSourceFile('src/main.ts')).toBe(true);
    expect(isAuditSourceFile('src/App.tsx')).toBe(true);
    expect(isAuditSourceFile('src/legacy.js')).toBe(true);
    expect(isAuditSourceFile('src/style.css')).toBe(false);
  });

  it('parses JS, TS, JSX, and TSX with accurate locations', () => {
    const root = createTempDir();
    const files = [
      { filePath: path.join(root, 'a.js'), text: 'const x = eval(a);\n' },
      { filePath: path.join(root, 'b.ts'), text: 'const y: number = 1;\n' },
      { filePath: path.join(root, 'c.jsx'), text: 'const el = <div id="x" />;\n' },
      { filePath: path.join(root, 'd.tsx'), text: 'const el: any = <span />;\n' },
    ];

    const parser = new AuditParser();
    try {
      const parsed = parser.parseFiles(files);
      expect(parsed).toHaveLength(4);
      for (const file of parsed) {
        expect(file.parseDiagnostics).toEqual([]);
        expect(file.sourceFile.statements.length).toBeGreaterThan(0);
      }
      expect(parsed[0]?.text).toContain('eval(a)');
    } finally {
      parser.dispose();
    }
  });

  it('surfaces syntax errors instead of skipping malformed files', () => {
    const root = createTempDir();
    const parser = new AuditParser();
    try {
      const [parsed] = parser.parseFiles([
        { filePath: path.join(root, 'broken.ts'), text: 'const = ;\n' },
      ]);
      expect(parsed?.parseDiagnostics.length).toBeGreaterThan(0);
      expect(parsed?.parseDiagnostics[0]?.line).toBe(1);
      expect(parsed?.parseDiagnostics[0]?.message).toContain('Variable declaration');
    } finally {
      parser.dispose();
    }
  });
});

describe('audit suppression', () => {
  it('supports rule-scoped next-line and block directives with reasons and expiry', () => {
    const root = createTempDir();
    const filePath = path.join(root, 'sample.js');
    const text = [
      '// addonova-audit-disable-next-line no-eval -- Trusted template.',
      'eval("1+1");',
      '// addonova-audit-disable no-new-function until: 2099-01-01',
      'new Function("return 1");',
      '// addonova-audit-enable no-new-function',
      'new Function("return 2");',
    ].join('\n');

    writeFileSync(filePath, text);
    const parser = new AuditParser();
    try {
      const [file] = parser.parseFiles([{ filePath, text }]);
      expect(file).toBeDefined();
      if (file === undefined) {
        return;
      }
      const suppressions = parseSuppressions(file);
      const index = new SuppressionIndex(suppressions, 6, '2026-01-01');
      expect(index.check('no-eval', 2)).toEqual({ suppressed: true, reason: 'Trusted template.' });
      expect(index.check('no-new-function', 2).suppressed).toBe(false);
      expect(index.check('no-new-function', 4).suppressed).toBe(true);
      expect(index.check('no-new-function', 6).suppressed).toBe(false);

      const expired = new SuppressionIndex(suppressions, 6, '2100-01-01');
      expect(expired.check('no-new-function', 4).suppressed).toBe(false);
    } finally {
      parser.dispose();
    }
  });

  it('finds directives after regex literals and quoted strings', () => {
    const root = createTempDir();
    const filePath = path.join(root, 'sample.js');
    const text = [
      'const re = /content\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')/i;',
      'const template = `"use strict"; return (${literal});`;',
      '// addonova-audit-disable-next-line no-new-function -- First.',
      'new Function("return 1");',
      'const str = "// addonova-audit-disable-next-line no-eval";',
      '// addonova-audit-disable-next-line no-new-function -- Second.',
      'new Function("return 2");',
    ].join('\n');

    writeFileSync(filePath, text);
    const parser = new AuditParser();
    try {
      const [file] = parser.parseFiles([{ filePath, text }]);
      if (file === undefined) {
        return;
      }
      const suppressions = parseSuppressions(file);
      expect(suppressions).toHaveLength(2);
      expect(suppressions.map((s) => s.line)).toEqual([3, 6]);
      const index = new SuppressionIndex(suppressions, 7, '2026-01-01');
      expect(index.check('no-new-function', 4)).toEqual({ suppressed: true, reason: 'First.' });
      expect(index.check('no-new-function', 7)).toEqual({ suppressed: true, reason: 'Second.' });
    } finally {
      parser.dispose();
    }
  });
});

describe('audit configuration', () => {
  const probeRule: AuditRule = {
    meta: {
      id: 'no-probe',
      category: 'security',
      defaultSeverity: 'error',
      description: 'Probe rule',
      rationale: 'Testing',
      recommendation: 'Avoid probe',
    },
    check(context) {
      context.report({ message: 'Probe detected', line: 2, column: 1 });
    },
  };

  it('applies presets, rule overrides, and CLI category filters', () => {
    const registry = createRuleRegistry([probeRule]);
    const recommended = resolveAuditConfig({ registry });
    expect(recommended.activeRules.get('no-probe')?.severity).toBe('error');

    const qualityOnly = resolveAuditConfig({
      registry,
      cli: { categories: ['quality'] },
    });
    expect(qualityOnly.activeRules.size).toBe(0);

    const configOverride = resolveAuditConfig({
      registry,
      userConfig: { rules: { 'no-probe': { severity: 'warning', options: { strict: true } } } },
    });
    expect(configOverride.activeRules.get('no-probe')).toEqual({
      severity: 'warning',
      options: { strict: true },
    });
  });

  it('rejects invalid audit configuration and unknown CLI rules', () => {
    expect(() => validateAuditConfig({ failOn: 'sometimes' })).toThrow();
    expect(() =>
      resolveAuditConfig({
        registry: createRuleRegistry([probeRule]),
        cli: { rules: ['no-such-rule'] },
      }),
    ).toThrow(/Unknown audit rule/);
  });

  it('applies file-specific overrides and reports suppression state', () => {
    const root = createTempDir();
    const filePath = path.join(root, 'a.js');
    const text = '// addonova-audit-disable-next-line no-probe -- Reason.\nconst a = 1;\n';
    const parser = new AuditParser();
    try {
      const [file] = parser.parseFiles([{ filePath, text }]);
      if (file === undefined) {
        return;
      }
      const plan = resolveAuditConfig({
        registry: createRuleRegistry([probeRule]),
        userConfig: {
          overrides: [{ files: ['a.js'], rules: { 'no-probe': 'info' } }],
        },
      });
      const hidden = runRulesOnFile(file, 'a.js', createRuleRegistry([probeRule]), plan);
      expect(hidden).toHaveLength(0);

      const shown = runRulesOnFile(
        file,
        'a.js',
        createRuleRegistry([probeRule]),
        plan,
        { showSuppressions: true },
      );
      expect(shown).toHaveLength(1);
      expect(shown[0]?.suppressed).toBe(true);
      expect(shown[0]?.suppressionReason).toBe('Reason.');
      expect(shown[0]?.severity).toBe('info');
    } finally {
      parser.dispose();
    }
  });
});

describe('audit reporters', () => {
  it('produces deterministic JSON, compact, stylish, and SARIF output', () => {
    const report = {
      version: 1 as const,
      diagnostics: [
        {
          ruleId: 'no-eval',
          severity: 'error' as const,
          category: 'security' as const,
          message: 'Avoid eval.',
          filePath: 'src/a.js',
          line: 2,
          column: 3,
          recommendation: 'Use JSON.parse.',
        },
      ],
      summary: {
        errors: 1,
        warnings: 0,
        info: 0,
        suppressed: 0,
        filesScanned: 1,
        parseErrors: 0,
      },
      failOn: 'error' as const,
      ok: false,
    };

    expect(JSON.parse(formatJsonReport(report))).toEqual(report);
    expect(formatCompactReport(report)).toContain('src/a.js:2:3: error [no-eval]');
    const stylish = formatStylishReport(report, createCliStyle(false), [
      { filePath: 'src/a.js', text: 'const x = 1;\n  eval("1");\n' },
    ]);
    expect(stylish).toContain('no-eval');
    expect(stylish).toContain('^');
    expect(stylish).toContain('Use JSON.parse.');
    expect(stylish).not.toContain('\u001B[');

    const sarif = JSON.parse(formatSarifReport(report)) as {
      version: string;
      runs: {
        tool: { driver: { name: string; rules: { id: string }[] } };
        results: { ruleId: string; level: string; message: { text: string } }[];
      }[];
    };
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0]?.tool.driver.name).toBe('addonova audit');
    expect(sarif.runs[0]?.tool.driver.rules).toEqual([{ id: 'no-eval', shortDescription: { text: 'Avoid eval() / dynamic code execution.' } }]);
    expect(sarif.runs[0]?.results[0]).toMatchObject({
      ruleId: 'no-eval',
      level: 'error',
      message: { text: 'Avoid eval.' },
    });
  });
});

describe('audit CLI arguments and execution', () => {
  it('parses audit options and flags', () => {
    const parsed = parseArgs([
      'audit',
      'src/',
      '--security',
      '--rule',
      'no-eval',
      '--severity',
      'warning',
      '--format=json',
      '--fix-dry-run',
      '--no-cache',
      '--changed',
      '--max-warnings',
      '0',
      '--show-suppressions',
    ]);
    expect(parsed.command).toBe('audit');
    expect(parsed.auditPath).toBe('src/');
    expect(parsed.security).toBe(true);
    expect(parsed.rules).toEqual(['no-eval']);
    expect(parsed.severity).toBe('warning');
    expect(parsed.format).toBe('json');
    expect(parsed.fixDryRun).toBe(true);
    expect(parsed.noCache).toBe(true);
    expect(parsed.changed).toBe(true);
    expect(parsed.maxWarnings).toBe(0);
    expect(parsed.showSuppressions).toBe(true);
  });

  it('rejects invalid audit option values', () => {
    expect(() => parseArgs(['audit', '--format=xml'])).toThrow();
    expect(() => parseArgs(['audit', '--severity=fatal'])).toThrow();
    expect(() => parseArgs(['audit', '--max-warnings', '-1'])).toThrow();
  });

  it('reports parse failures with exit code 1 and config errors with exit code 2', async () => {
    const root = createTempDir();
    mkdirSync(path.join(root, 'src'));
    writeFileSync(path.join(root, 'src', 'broken.ts'), 'const = ;\n');

    const brokenIo = createIo(root);
    expect(await runCli(['audit', '--format=json'], brokenIo.io)).toBe(1);
    const jsonText = brokenIo.stdout().slice(brokenIo.stdout().indexOf('{'));
    const json = JSON.parse(jsonText) as {
      summary: { parseErrors: number };
      diagnostics: { ruleId: string }[];
    };
    expect(json.summary.parseErrors).toBe(1);
    expect(json.diagnostics[0]?.ruleId).toBe('parse-error');

    const invalidIo = createIo(root);
    expect(await runCli(['audit', '--rule', 'no-unknown-rule'], invalidIo.io)).toBe(2);
    expect(invalidIo.stderr()).toContain('ADDONOVA_AUDIT_UNKNOWN_RULE');

    const optionIo = createIo(root);
    expect(await runCli(['audit', '--format=xml'], optionIo.io)).toBe(2);
    expect(optionIo.stderr()).toContain('ADDONOVA_CLI_INVALID_VALUE');
  });
});
