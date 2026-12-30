import { resolveManifestObject } from '../../browser/manifest.ts';
import { formatCompactReport } from '../../audit/reporters/compact.ts';
import { formatJsonReport } from '../../audit/reporters/json.ts';
import { formatSarifReport } from '../../audit/reporters/sarif.ts';
import { formatStylishReport } from '../../audit/reporters/stylish.ts';
import { runAudit } from '../../audit/engine/auditor.ts';
import { toRelativePosix } from '../../audit/engine/auditor.ts';
import { isAddonovaError, toDiagnostic } from '../../core/errors.ts';
import type { CommandContext } from '../command.ts';
import { formatDiagnostic } from '../format.ts';
import { getCliStyle } from '../style.ts';
import type { AuditCategory, AuditFormat, AuditRunOptions } from '../../audit/types.ts';

export function auditCommand(context: CommandContext): number {
  const style = getCliStyle(context.io);
  const options = context.options;

  const format: AuditFormat =
    options.format ?? (options.json ? 'json' : 'stylish');
  const categories: AuditCategory[] = [];

  if (options.security === true) {
    categories.push('security');
  }
  if (options.browserExtension === true) {
    categories.push('browser-extension');
  }
  if (options.quality === true) {
    categories.push('quality', 'reliability');
  }
  if (options.performance === true) {
    categories.push('performance');
  }

  const primaryBrowser = context.config.browsers[0];
  const manifest =
    primaryBrowser === undefined
      ? undefined
      : resolveManifestObject(context.config.manifest, primaryBrowser, {
          mode: context.config.mode,
          command: 'audit',
          defaults: context.config.manifestDefaults,
        });

  const runOptions: AuditRunOptions = {
    cwd: context.io.cwd,
    root: context.config.root,
    ...(context.config.audit === undefined
      ? {}
      : { config: context.config.audit }),
    ...(options.auditPath === undefined ? {} : { targets: [options.auditPath] }),
    ...(categories.length > 0 ? { categories } : {}),
    ...(options.rules === undefined ? {} : { rules: options.rules }),
    ...(options.severity === undefined ? {} : { severity: options.severity }),
    format,
    ...(options.fix === true ? { fix: true } : {}),
    ...(options.fixDryRun === true ? { fixDryRun: true } : {}),
    ...(options.noCache === true ? { noCache: true } : {}),
    ...(options.changed === true ? { changed: true } : {}),
    ...(options.maxWarnings === undefined ? {} : { maxWarnings: options.maxWarnings }),
    ...(options.showSuppressions === true ? { showSuppressions: true } : {}),
    ...(manifest === undefined ? {} : { manifest }),
    ...(primaryBrowser === undefined
      ? {}
      : { manifestVersion: primaryBrowser.manifestVersion }),
  };

  let result;

  try {
    result = runAudit(runOptions);
  } catch (error) {
    context.io.stderr.write(`${formatDiagnostic(toAuditError(error), style)}\n`);
    return 2;
  }

  if (format === 'json') {
    context.io.stdout.write(`${formatJsonReport(result.report)}\n`);
  } else if (format === 'sarif') {
    context.io.stdout.write(`${formatSarifReport(result.report)}\n`);
  } else if (format === 'compact') {
    context.io.stdout.write(`${formatCompactReport(result.report)}\n`);
  } else {
    const files = result.files.map((file) => ({
      filePath: toRelativePosix(runOptions.root, file.filePath),
      text: file.text,
    }));
    context.io.stdout.write(`${formatStylishReport(result.report, style, files)}\n`);
  }

  if (result.fix !== undefined && format !== 'json') {
    const mode = options.fixDryRun === true ? 'Fix dry-run' : 'Fixes';
    context.io.stderr.write(
      `${mode}: ${result.fix.applied} applied, ${result.fix.skipped} skipped, ${result.fix.conflicts} conflicts.\n`,
    );
  }

  return result.report.ok ? 0 : 1;
}

function toAuditError(error: unknown): ReturnType<typeof toDiagnostic> {
  if (isAddonovaError(error)) {
    return error.diagnostic;
  }

  return {
    code: 'ADDONOVA_AUDIT_EXECUTION_FAILED',
    severity: 'error',
    message: error instanceof Error ? error.message : String(error),
    suggestion: 'Check the source files and audit configuration, then retry.',
  };
}
