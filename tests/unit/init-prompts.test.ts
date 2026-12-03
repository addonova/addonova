import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { parseArgs } from '../../src/cli/args.ts';
import type { CliIo } from '../../src/cli/command.ts';
import { initCommand } from '../../src/cli/commands/init.ts';
import type { InitPrompter, TemplateChoice } from '../../src/cli/prompts.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('initCommand prompts', () => {
  it('prompts for a template and project name when both are missing', async () => {
    const root = createTempDirectory();
    const { io, stdout } = createIo(root);
    const calls: string[] = [];
    const prompter = createPrompter({
      calls,
      template: 'vue',
      projectName: 'my-extension',
    });

    const exitCode = await initCommand({
      cwd: root,
      options: parseArgs(['init']),
      io,
      interactive: true,
      prompter,
    });

    expect(exitCode).toBe(0);
    expect(calls).toEqual([
      'intro:addonova init',
      'select:vanilla-ts',
      'projectName',
      'outro:Scaffold complete.',
    ]);
    expect(stdout()).toContain('Scaffolded Vue + TypeScript');
    expect(
      existsSync(path.join(root, 'my-extension', 'addonova.config.ts')),
    ).toBe(true);
  });

  it('does not prompt when template and directory are provided', async () => {
    const root = createTempDirectory();
    const { io } = createIo(root);
    const prompter: InitPrompter = {
      intro() {
        throw new Error('intro should not run');
      },
      selectTemplate() {
        throw new Error('selectTemplate should not run');
      },
      projectName() {
        throw new Error('projectName should not run');
      },
      outro() {
        throw new Error('outro should not run');
      },
      cancel() {
        throw new Error('cancel should not run');
      },
    };

    const exitCode = await initCommand({
      cwd: root,
      options: parseArgs(['init', 'app', '--template', 'react']),
      io,
      interactive: true,
      prompter,
    });

    expect(exitCode).toBe(0);
    expect(existsSync(path.join(root, 'app', 'addonova.config.ts'))).toBe(true);
  });

  it('prompts only for the missing directory', async () => {
    const root = createTempDirectory();
    const { io } = createIo(root);
    const calls: string[] = [];
    const prompter = createPrompter({
      calls,
      projectName: 'named-app',
    });

    const exitCode = await initCommand({
      cwd: root,
      options: parseArgs(['init', '--template', 'react']),
      io,
      interactive: true,
      prompter,
    });

    expect(exitCode).toBe(0);
    expect(calls).toEqual([
      'intro:addonova init',
      'projectName',
      'outro:Scaffold complete.',
    ]);
    expect(existsSync(path.join(root, 'named-app', 'addonova.config.ts'))).toBe(
      true,
    );
  });

  it('cancels cleanly without writing files', async () => {
    const root = createTempDirectory();
    const { io } = createIo(root);
    const calls: string[] = [];
    const prompter = createPrompter({
      calls,
      template: null,
    });

    const exitCode = await initCommand({
      cwd: root,
      options: parseArgs(['init']),
      io,
      interactive: true,
      prompter,
    });

    expect(exitCode).toBe(0);
    expect(calls).toContain('cancel:Init cancelled.');
    expect(readdirSync(root)).toEqual([]);
  });

  it('uses defaults without prompting in a non-interactive environment', async () => {
    const root = createTempDirectory();
    const { io } = createIo(root);

    const exitCode = await initCommand({
      cwd: root,
      options: parseArgs(['init']),
      io,
      interactive: false,
    });

    expect(exitCode).toBe(0);
    expect(existsSync(path.join(root, 'addonova.config.ts'))).toBe(true);
  });
});

interface PrompterOptions {
  calls: string[];
  template?: string | null;
  projectName?: string | null;
}

function createPrompter(options: PrompterOptions): InitPrompter {
  return {
    intro(message: string): void {
      options.calls.push(`intro:${message}`);
    },
    async selectTemplate(
      _choices: readonly TemplateChoice[],
      initialValue?: string,
    ): Promise<string | null> {
      options.calls.push(`select:${initialValue ?? ''}`);
      return options.template === undefined ? 'vanilla-ts' : options.template;
    },
    async projectName(): Promise<string | null> {
      options.calls.push('projectName');
      return options.projectName === undefined ? 'my-extension' : options.projectName;
    },
    outro(message: string): void {
      options.calls.push(`outro:${message}`);
    },
    cancel(message: string): void {
      options.calls.push(`cancel:${message}`);
    },
  };
}

function createTempDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-init-prompts-'));
  tempDirs.push(directory);
  return directory;
}

function createIo(cwd: string): {
  io: CliIo;
  stdout: () => string;
  stderr: () => string;
} {
  let stdout = '';
  let stderr = '';

  return {
    io: {
      cwd,
      stdout: {
        write(chunk: string) {
          stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          stderr += chunk;
          return true;
        },
      },
      color: false,
    },
    stdout: () => stdout,
    stderr: () => stderr,
  };
}
