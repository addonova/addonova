import type { Readable, Writable } from 'node:stream';
import * as readline from 'node:readline';

export interface TemplateChoice {
  value: string;
  label: string;
  hint: string;
}

export const TEMPLATE_CHOICES = [
  {
    value: 'vanilla-js',
    label: 'Vanilla',
    hint: 'JavaScript, no build-time framework',
  },
  {
    value: 'vanilla-ts',
    label: 'TypeScript',
    hint: 'Typed, recommended default',
  },
  {
    value: 'react',
    label: 'React',
    hint: 'React 19 with TypeScript',
  },
  {
    value: 'vue',
    label: 'Vue',
    hint: 'Vue 3 with TypeScript render functions',
  },
  {
    value: 'svelte',
    label: 'Svelte',
    hint: 'Svelte 5 with the compiler plugin',
  },
] as const satisfies readonly TemplateChoice[];

export interface InitPrompter {
  intro(message: string): void;
  selectTemplate(
    choices: readonly TemplateChoice[],
    initialValue?: string,
  ): Promise<string | null>;
  projectName(): Promise<string | null>;
  outro(message: string): void;
  cancel(message: string): void;
}

export interface InitPrompterStreams {
  input?: Readable;
  output?: Writable;
}

interface Keypress {
  name?: string;
  ctrl?: boolean;
  sequence?: string;
}

type RawModeInput = Readable & {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
};

export function createInitPrompter(
  streams: InitPrompterStreams = {},
): InitPrompter {
  const input = (streams.input ?? process.stdin) as RawModeInput;
  const output = (streams.output ?? process.stdout) as Writable & {
    isTTY?: boolean;
  };

  return {
    intro(message: string): void {
      writeLine(output, `\nT  ${message}`);
    },
    async selectTemplate(
      choices: readonly TemplateChoice[],
      initialValue?: string,
    ): Promise<string | null> {
      if (choices.length === 0) {
        return null;
      }

      const selected = Math.max(
        0,
        choices.findIndex((choice) => choice.value === initialValue),
      );

      return promptSelect(input, output, 'Select a template', choices, selected);
    },
    async projectName(): Promise<string | null> {
      return promptText(input, output, 'Project name', 'my-extension');
    },
    outro(message: string): void {
      writeLine(output, `|\n—  ${message}`);
    },
    cancel(message: string): void {
      writeLine(output, `|\n—  ${message}`);
    },
  };
}

export function validateProjectName(
  value: string | undefined,
): string | undefined {
  const name = (value ?? '').trim();

  if (name === '') {
    return 'Enter a project name.';
  }

  if (name === '.' || name === '..') {
    return 'Use a directory name such as my-extension.';
  }

  if (name.includes('/') || name.includes('\\')) {
    return 'Project name cannot contain path separators.';
  }

  if (!/^[A-Za-z0-9._-]+$/.test(name)) {
    return 'Use letters, numbers, dots, dashes, or underscores.';
  }

  return undefined;
}

function promptSelect(
  input: RawModeInput,
  output: Writable & { isTTY?: boolean },
  message: string,
  choices: readonly TemplateChoice[],
  initialIndex: number,
): Promise<string | null> {
  let index = initialIndex;
  let renderedLines = 0;

  const render = (): void => {
    const lines = [
      '|',
      `o  ${message}`,
      ...choices.map((choice, choiceIndex) => {
        const active = choiceIndex === index;
        const pointer = active ? '>' : ' ';
        const hint = active ? `  ${choice.hint}` : '';
        return `|  ${pointer} ${choice.label}${hint}`;
      }),
      '|',
    ];

    if (renderedLines > 0) {
      output.write(`\u001B[${renderedLines}A\u001B[J`);
    }

    output.write(`${lines.join('\n')}\n`);
    renderedLines = lines.length;
  };

  render();

  return withKeypress(input, (key, resolve) => {
    if (key.ctrl && key.name === 'c') {
      resolve(null);
      return;
    }

    if (key.name === 'escape') {
      resolve(null);
      return;
    }

    if (key.name === 'up') {
      index = (index - 1 + choices.length) % choices.length;
      render();
      return;
    }

    if (key.name === 'down') {
      index = (index + 1) % choices.length;
      render();
      return;
    }

    if (key.name === 'return' || key.name === 'enter') {
      resolve(choices[index]?.value ?? null);
    }
  });
}

function promptText(
  input: RawModeInput,
  output: Writable & { isTTY?: boolean },
  message: string,
  placeholder: string,
): Promise<string | null> {
  let value = '';
  let error: string | undefined;
  let renderedLines = 0;

  const render = (): void => {
    const display = value.length > 0 ? value : placeholder;
    const lines = ['|', `o  ${message}`, `|  ${display}`];
    if (error !== undefined) {
      lines.push(`|  ${error}`);
    }
    lines.push('|');

    if (renderedLines > 0) {
      output.write(`\u001B[${renderedLines}A\u001B[J`);
    }

    output.write(`${lines.join('\n')}\n`);
    renderedLines = lines.length;
  };

  render();

  return withKeypress(input, (key, resolve) => {
    if (key.ctrl && key.name === 'c') {
      resolve(null);
      return;
    }

    if (key.name === 'escape') {
      resolve(null);
      return;
    }

    if (key.name === 'backspace') {
      if (value.length > 0) {
        value = value.slice(0, -1);
        error = undefined;
        render();
      }
      return;
    }

    if (key.name === 'return' || key.name === 'enter') {
      const validationError = validateProjectName(value);
      if (validationError !== undefined) {
        error = validationError;
        render();
        return;
      }

      resolve(value.trim());
      return;
    }

    const char = key.sequence;
    if (char !== undefined && char.length === 1 && !key.ctrl && char >= ' ') {
      value += char;
      error = undefined;
      render();
    }
  });
}

function withKeypress<T>(
  input: RawModeInput,
  onKeypress: (
    key: Keypress,
    resolve: (value: T) => void,
  ) => void,
): Promise<T> {
  return new Promise<T>((resolve) => {
    readline.emitKeypressEvents(input);
    if (input.isTTY === true) {
      input.resume();
    }

    const previousRawMode = getRawMode(input);
    if (input.isTTY === true && typeof input.setRawMode === 'function') {
      input.setRawMode(true);
    }

    let settled = false;
    const finish = (value: T): void => {
      if (settled) {
        return;
      }

      settled = true;
      input.off('keypress', handleKeypress);
      if (input.isTTY === true && typeof input.setRawMode === 'function') {
        input.setRawMode(previousRawMode);
      }
      if (input.isTTY === true) {
        input.pause();
      }
      resolve(value);
    };

    const handleKeypress = (str: string | undefined, key: Keypress = {}): void => {
      const sequence = key.sequence ?? str;
      onKeypress(
        {
          ...(key.name === undefined ? {} : { name: key.name }),
          ...(key.ctrl === undefined ? {} : { ctrl: key.ctrl }),
          ...(sequence === undefined ? {} : { sequence }),
        },
        finish,
      );
    };

    input.on('keypress', handleKeypress);
  });
}

function getRawMode(input: RawModeInput): boolean {
  return (input as RawModeInput & { isRaw?: boolean }).isRaw === true;
}

function writeLine(output: Writable, message: string): void {
  output.write(`${message}\n`);
}
