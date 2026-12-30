import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { runAudit } from '../../src/audit/engine/auditor.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function createTempDir(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-audit-fix-'));
  tempDirs.push(directory);
  return directory;
}

describe('audit fixes and cache', () => {
  it('reports fixable string timer and applies fix when requested', () => {
    const root = createTempDir();
    const file = path.join(root, 'src', 'a.js');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'setTimeout("doWork()", 10);\n', 'utf8');

    const dry = runAudit({ cwd: root, root, fixDryRun: true });
    expect(dry.report.diagnostics.some((d) => d.ruleId === 'no-string-timer' && d.fix !== undefined)).toBe(true);
    expect(dry.fix?.applied).toBe(1);
    expect(readFileSync(file, 'utf8')).toContain('"doWork()"');

    const applied = runAudit({ cwd: root, root, fix: true });
    expect(applied.fix?.applied).toBe(1);
    expect(applied.report.diagnostics.some((d) => d.ruleId === 'no-string-timer')).toBe(false);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('() => { doWork() }');
    expect(text).not.toContain('"doWork()"');
  });

  it('isolates cached diagnostics across different active rule sets', () => {
    const root = createTempDir();
    const file = path.join(root, 'src', 'a.js');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'setTimeout("doWork()", 10);\neval("1+1");\n', 'utf8');

    const all = runAudit({ cwd: root, root });
    expect(all.report.diagnostics.some((d) => d.ruleId === 'no-eval')).toBe(true);
    expect(all.report.diagnostics.some((d) => d.ruleId === 'no-string-timer')).toBe(true);

    const onlyTimer = runAudit({ cwd: root, root, rules: ['no-string-timer'] });
    expect(onlyTimer.report.diagnostics.some((d) => d.ruleId === 'no-string-timer')).toBe(true);
    expect(onlyTimer.report.diagnostics.some((d) => d.ruleId === 'no-eval')).toBe(false);
  });

  it('uses cache on second run and can be disabled', () => {
    const root = createTempDir();
    const file = path.join(root, 'src', 'a.js');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'eval("1")\n', 'utf8');

    const first = runAudit({ cwd: root, root });
    expect(first.report.diagnostics.some((d) => d.ruleId === 'no-eval')).toBe(true);
    const second = runAudit({ cwd: root, root });
    expect(second.report.diagnostics.some((d) => d.ruleId === 'no-eval')).toBe(true);
    const noCache = runAudit({ cwd: root, root, noCache: true });
    expect(noCache.report.diagnostics.some((d) => d.ruleId === 'no-eval')).toBe(true);
  });

  it('respects changed-only mode', () => {
    const root = createTempDir();
    mkdirSync(path.join(root, 'src'), { recursive: true });
    writeFileSync(path.join(root, 'src', 'a.js'), 'eval("1")\n', 'utf8');
    // not a git repo => changed mode falls back to normal discovery
    const result = runAudit({ cwd: root, root, changed: true });
    expect(result.report.summary.filesScanned).toBe(1);
  });
});
