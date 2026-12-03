import path from 'node:path';

import { DEFAULT_TEMPLATE, initProject } from '../../core/init.ts';
import type { PackageManager } from '../../core/init.ts';
import type { CliOptions } from '../args.ts';
import type { CliIo } from '../command.ts';
import {
  createInitPrompter,
  TEMPLATE_CHOICES,
} from '../prompts.ts';
import type { InitPrompter } from '../prompts.ts';
import { getCliStyle, isInteractive, SYMBOLS } from '../style.ts';

export interface InitCommandContext {
  cwd: string;
  options: CliOptions;
  io: CliIo;
  interactive?: boolean;
  prompter?: InitPrompter;
}

export async function initCommand(context: InitCommandContext): Promise<number> {
  const style = getCliStyle(context.io);
  const interactive = context.interactive ?? isInteractive(context.io);
  const prompter =
    context.prompter ?? (interactive ? createInitPrompter() : null);
  let directory = context.options.directory;
  let template = context.options.template;
  let introShown = false;

  if (prompter !== null && interactive) {
    const showIntro = (): void => {
      if (!introShown) {
        prompter.intro('addonova init');
        introShown = true;
      }
    };

    if (template === undefined) {
      showIntro();
      const selected = await prompter.selectTemplate(
        TEMPLATE_CHOICES,
        DEFAULT_TEMPLATE,
      );

      if (selected === null) {
        prompter.cancel('Init cancelled.');
        return 0;
      }

      template = selected;
    }

    if (directory === undefined) {
      showIntro();
      const name = await prompter.projectName();

      if (name === null) {
        prompter.cancel('Init cancelled.');
        return 0;
      }

      directory = name;
    }
  }

  const result = await initProject({
    cwd: context.cwd,
    ...(directory === undefined ? {} : { directory }),
    ...(template === undefined ? {} : { template }),
    ...(context.options.packageManager === undefined
      ? {}
      : { packageManager: context.options.packageManager }),
    ...(context.options.git === undefined ? {} : { git: context.options.git }),
    ...(context.options.force === undefined
      ? {}
      : { force: context.options.force }),
    ...(context.options.offline === undefined
      ? {}
      : { offline: context.options.offline }),
    ...(context.io.env === undefined ? {} : { env: context.io.env }),
  });

  const relativeRoot = path.relative(context.cwd, result.root) || '.';
  const lines = [
    `${style.green(SYMBOLS.success)} Scaffolded ${style.bold(result.label)} in ${style.cyan(
      relativeRoot,
    )}`,
    `  Template  ${result.template}`,
    `  Files     ${result.files.length}`,
    `  Package   ${result.packageManager}`,
    `  Git       ${result.gitInitialized ? 'initialized' : 'skipped'}`,
  ];

  for (const warning of result.warnings) {
    lines.push(`  ${style.yellow(SYMBOLS.warning)} ${warning}`);
  }

  lines.push('', style.bold('Next steps:'));

  if (relativeRoot !== '.') {
    lines.push(`  cd ${relativeRoot}`);
  }

  lines.push(
    `  ${result.packageManager} install`,
    `  ${runScriptCommand(result.packageManager, 'dev')}`,
  );

  context.io.stdout.write(`${lines.join('\n')}\n`);

  if (prompter !== null && introShown) {
    prompter.outro('Scaffold complete.');
  }

  return 0;
}

function runScriptCommand(manager: PackageManager, script: string): string {
  return manager === 'npm' ? `npm run ${script}` : `${manager} ${script}`;
}
