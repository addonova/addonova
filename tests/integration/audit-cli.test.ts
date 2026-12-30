import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { runCli } from '../../src/cli/run.ts';
import type { CliIo } from '../../src/cli/command.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function createProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'addonova-audit-cli-'));
  tempDirs.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents, 'utf8');
  }

  return root;
}

function createIo(cwd: string, env: NodeJS.ProcessEnv = process.env): {
  io: CliIo;
  stdout: () => string;
  stderr: () => string;
} {
  let out = '';
  let err = '';
  return {
    io: {
      cwd,
      env,
      stdout: {
        write(chunk: string) {
          out += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          err += chunk;
          return true;
        },
      },
    },
    stdout: () => out,
    stderr: () => err,
  };
}

interface JsonReport {
  summary: { errors: number; warnings: number; filesScanned: number };
  diagnostics: { ruleId: string; filePath: string; line: number; severity: string }[];
}

describe('audit CLI integration', () => {
  it('emits clean JSON and SARIF reports with accurate exit codes', async () => {
    const root = createProject({
      'src/a.js': 'eval("1+1");\n',
    });

    const jsonIo = createIo(root);
    expect(
      await runCli(['audit', '--format=json', '--max-warnings=0'], jsonIo.io),
    ).toBe(1);
    expect(jsonIo.stderr()).toBe('');
    expect(jsonIo.stdout().startsWith('{')).toBe(true);
    const json = JSON.parse(jsonIo.stdout()) as JsonReport;
    expect(json.summary.errors).toBeGreaterThan(0);
    expect(json.diagnostics.map((d) => d.ruleId)).toContain('no-eval');

    const sarifIo = createIo(root);
    expect(await runCli(['audit', '--format=sarif'], sarifIo.io)).toBe(1);
    expect(sarifIo.stderr()).toBe('');
    const sarif = JSON.parse(sarifIo.stdout()) as {
      version: string;
      runs: { results: { ruleId: string; message: { text: string } }[] }[];
    };
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0]?.results.map((r) => r.ruleId)).toContain('no-eval');

    const invalidIo = createIo(root);
    expect(await runCli(['audit', '--format=xml'], invalidIo.io)).toBe(2);
    expect(invalidIo.stderr()).toContain('ADDONOVA_CLI_INVALID_VALUE');
  });

  it('isolates cached results between full and rule-filtered runs', async () => {
    const root = createProject({
      'src/a.js': 'eval("1+1");\nsetTimeout("doWork()", 10);\n',
    });

    const firstIo = createIo(root);
    expect(await runCli(['audit', '--format=json'], firstIo.io)).toBe(1);
    const first = JSON.parse(firstIo.stdout()) as JsonReport;
    expect(first.diagnostics.map((d) => d.ruleId)).toContain('no-eval');
    expect(first.diagnostics.map((d) => d.ruleId)).toContain('no-string-timer');

    const filteredIo = createIo(root);
    expect(
      await runCli(['audit', '--rule', 'no-eval', '--format=json'], filteredIo.io),
    ).toBe(1);
    const filtered = JSON.parse(filteredIo.stdout()) as JsonReport;
    expect(filtered.diagnostics.map((d) => d.ruleId)).toEqual(['no-eval']);
  });

  it('applies safe fixes and re-scans the fixed files', async () => {
    const root = createProject({
      'src/a.js': 'setTimeout("doWork()", 10);\n',
    });

    const io = createIo(root);
    expect(await runCli(['audit', '--fix', '--format=json'], io.io)).toBe(0);
    const report = JSON.parse(io.stdout()) as JsonReport;
    expect(report.diagnostics.map((d) => d.ruleId)).not.toContain('no-string-timer');
    expect(readFileSync(path.join(root, 'src', 'a.js'), 'utf8')).toContain(
      '() => { doWork() }',
    );
  });

  it('honors audit config rules and manifest diagnostics', async () => {
    const root = createProject({
      'addonova.config.ts': [
        'export default {',
        '  manifest: { manifest_version: 3, permissions: ["debugger"] },',
        '  audit: { rules: { "no-excessive-permissions": "error" } },',
        '};',
      ].join('\n'),
      'src/a.js': 'const ok = 1;\n',
    });

    const io = createIo(root);
    expect(await runCli(['audit', '--format=json'], io.io)).toBe(1);
    const report = JSON.parse(io.stdout()) as JsonReport;
    expect(report.diagnostics.map((d) => d.ruleId)).toContain(
      'no-excessive-permissions',
    );
  });

  it('audits only changed files when git is available', async () => {
    const root = createProject({
      'src/a.js': 'eval("1");\n',
      'src/b.js': 'eval("2");\n',
    });

    const env =
      process.platform === 'win32'
        ? {
            ...process.env,
            ComSpec: process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe',
            PATH: [
              process.env.PATH ?? '',
              'C:\\Windows\\System32',
              'C:\\Program Files\\Git\\cmd',
            ].join(';'),
          }
        : process.env;
    const git = (args: string): void => {
      execSync(`git ${args}`, {
        cwd: root,
        env,
        ...(process.platform === 'win32' ? { shell: env.ComSpec } : {}),
        stdio: 'ignore',
        encoding: 'utf8',
      });
    };
    git('init');
    git('-c user.name=Test -c user.email=test@example.com add .');
    git('-c user.name=Test -c user.email=test@example.com commit -m init');

    writeFileSync(path.join(root, 'src', 'b.js'), 'eval("updated");\n', 'utf8');
    git('-c user.name=Test -c user.email=test@example.com add src/b.js');

    const io = createIo(root, env);
    expect(await runCli(['audit', '--changed', '--format=json'], io.io)).toBe(1);
    const report = JSON.parse(io.stdout()) as JsonReport;
    expect(report.summary.filesScanned).toBe(1);
    expect(report.diagnostics[0]?.filePath).toBe('src/b.js');
  });
});
