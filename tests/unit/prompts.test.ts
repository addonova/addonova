import { PassThrough } from 'node:stream';

import { describe, expect, it } from '@guchho/test';

import {
  createInitPrompter,
  TEMPLATE_CHOICES,
  validateProjectName,
} from '../../src/cli/prompts.ts';

describe('init prompter', () => {
  it('selects a template with arrow keys and enter', async () => {
    const input = createInput();
    const { output, text } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.selectTemplate(TEMPLATE_CHOICES, 'vanilla-ts');
    await tick();
    input.emit('keypress', '', { name: 'down' });
    input.emit('keypress', '', { name: 'return' });

    expect(await result).toBe('react');
    expect(text()).toContain('Select a template');
  });

  it('cancels template selection with escape', async () => {
    const input = createInput();
    const { output } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.selectTemplate(TEMPLATE_CHOICES, 'vanilla-ts');
    await tick();
    input.emit('keypress', '', { name: 'escape' });

    expect(await result).toBeNull();
  });

  it('cancels template selection with ctrl+c', async () => {
    const input = createInput();
    const { output } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.selectTemplate(TEMPLATE_CHOICES, 'vanilla-ts');
    await tick();
    input.emit('keypress', 'c', { name: 'c', ctrl: true });

    expect(await result).toBeNull();
  });

  it('accepts text input for project name', async () => {
    const input = createInput();
    const { output } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.projectName();
    await tick();
    press(input, 'my-app');
    input.emit('keypress', '', { name: 'return' });

    expect(await result).toBe('my-app');
  });

  it('validates project name and allows retry', async () => {
    const input = createInput();
    const { output, text } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.projectName();
    await tick();
    input.emit('keypress', '', { name: 'return' });
    await tick();
    press(input, 'good-name');
    input.emit('keypress', '', { name: 'return' });

    expect(await result).toBe('good-name');
    expect(text()).toContain('Enter a project name.');
  });

  it('supports backspace and cancel in text input', async () => {
    const input = createInput();
    const { output } = createOutput();
    const prompter = createInitPrompter({ input, output });

    const result = prompter.projectName();
    await tick();
    press(input, 'abx');
    input.emit('keypress', '', { name: 'backspace' });
    input.emit('keypress', '', { name: 'escape' });

    expect(await result).toBeNull();
  });
});

describe('validateProjectName', () => {
  it('rejects invalid names', () => {
    expect(validateProjectName('')).toBe('Enter a project name.');
    expect(validateProjectName('.')).toBe(
      'Use a directory name such as my-extension.',
    );
    expect(validateProjectName('a/b')).toBe(
      'Project name cannot contain path separators.',
    );
    expect(validateProjectName('bad name')).toBe(
      'Use letters, numbers, dots, dashes, or underscores.',
    );
  });
});

function createInput(): PassThrough & {
  isTTY: boolean;
  setRawMode: (mode: boolean) => void;
} {
  const input = new PassThrough() as PassThrough & {
    isTTY: boolean;
    setRawMode: (mode: boolean) => void;
  };
  input.isTTY = true;
  input.setRawMode = () => undefined;
  return input;
}

function createOutput(): { output: PassThrough & { isTTY: boolean }; text: () => string } {
  const output = new PassThrough() as PassThrough & { isTTY: boolean };
  output.isTTY = true;
  let value = '';
  output.on('data', (chunk) => {
    value += String(chunk);
  });
  return { output, text: () => value };
}

function press(
  input: PassThrough,
  value: string,
): void {
  for (const char of value) {
    input.emit('keypress', char, { sequence: char, name: char });
  }
}

async function tick(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}
