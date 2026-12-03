import type { Readable, Writable } from 'node:stream';

import {
  cancel,
  intro,
  isCancel,
  outro,
  select,
  text,
} from '@clack/prompts';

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

export function createInitPrompter(
  streams: InitPrompterStreams = {},
): InitPrompter {
  const common = {
    input: streams.input ?? process.stdin,
    output: streams.output ?? process.stdout,
  };

  return {
    intro(message: string): void {
      intro(message, common);
    },
    async selectTemplate(
      choices: readonly TemplateChoice[],
      initialValue?: string,
    ): Promise<string | null> {
      const result = await select<string>({
        message: 'Select a template',
        options: choices.map((choice) => ({
          value: choice.value,
          label: choice.label,
          hint: choice.hint,
        })),
        ...(initialValue === undefined ? {} : { initialValue }),
        ...common,
      });

      return isCancel(result) ? null : result;
    },
    async projectName(): Promise<string | null> {
      const result = await text({
        message: 'Project name',
        placeholder: 'my-extension',
        validate: validateProjectName,
        ...common,
      });

      return isCancel(result) ? null : result.trim();
    },
    outro(message: string): void {
      outro(message, common);
    },
    cancel(message: string): void {
      cancel(message, common);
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
