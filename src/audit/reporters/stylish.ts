import type { CliStyle } from '../../cli/style.ts';
import { SYMBOLS } from '../../cli/style.ts';
import { compareDiagnostics } from '../severity.ts';
import type { AuditDiagnostic, AuditReport, AuditSummary } from '../types.ts';

export function formatStylishReport(
  report: AuditReport,
  style: CliStyle,
  files: readonly { readonly filePath: string; readonly text: string }[] = [],
): string {
  const lines: string[] = [];
  const fileMap = new Map(files.map((file) => [file.filePath, file.text]));
  const diagnostics = [...report.diagnostics].sort(compareDiagnostics);
  let lastFile: string | undefined;

  for (const diagnostic of diagnostics) {
    if (diagnostic.filePath !== lastFile) {
      lastFile = diagnostic.filePath;
      lines.push('');
      lines.push(style.bold(diagnostic.filePath));
    }

    const severity = paintSeverity(style, diagnostic.severity);
    const symbol = severitySymbol(style, diagnostic.severity);
    const position = `${diagnostic.line}:${diagnostic.column}`;
    const confidence =
      diagnostic.confidence !== undefined && diagnostic.confidence !== 'high'
        ? style.dim(` (${diagnostic.confidence} confidence)`)
        : '';
    const suppressed = diagnostic.suppressed === true
      ? style.dim(
          ` [suppressed${diagnostic.suppressionReason === undefined ? '' : `: ${diagnostic.suppressionReason}`}]`,
        )
      : '';

    lines.push(
      `  ${symbol} ${severity} ${style.dim(diagnostic.ruleId)} ${style.dim(position)}  ${diagnostic.message}${confidence}${suppressed}`,
    );

    const excerpt = sourceExcerpt(fileMap.get(diagnostic.filePath), diagnostic.line, diagnostic.column);
    if (excerpt !== undefined) {
      lines.push(style.dim(`      ${excerpt}`));
      lines.push(
        style.dim('      ') +
          style.paint(`${' '.repeat(Math.max(0, diagnostic.column - 1))}^`, severityStyleCode(diagnostic.severity)),
      );
    }

    for (const related of diagnostic.relatedLocations ?? []) {
      lines.push(
        style.dim(
          `      related: ${related.filePath}:${related.line}:${related.column} ${related.message}`,
        ),
      );
    }

    if (diagnostic.recommendation !== undefined && diagnostic.recommendation.length > 0) {
      lines.push(style.dim(`      fix: ${diagnostic.recommendation}`));
    }
  }

  lines.push('');
  lines.push(summaryLine(report.summary, style));

  return lines.join('\n');
}

function sourceExcerpt(
  text: string | undefined,
  line: number,
  column: number,
): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  const sourceLine = text.split('\n')[line - 1];
  if (sourceLine === undefined) {
    return undefined;
  }
  const trimmed = sourceLine.trimEnd();
  return trimmed.length <= 160
    ? trimmed
    : `${trimmed.slice(0, Math.max(column, 157))}...`;
}

function paintSeverity(style: CliStyle, severity: AuditDiagnostic['severity']): string {
  if (severity === 'error') {
    return style.red(severity);
  }
  if (severity === 'warning') {
    return style.yellow(severity);
  }
  return style.cyan(severity);
}

function severityStyleCode(severity: AuditDiagnostic['severity']): string {
  if (severity === 'error') {
    return '\u001B[31m';
  }
  if (severity === 'warning') {
    return '\u001B[33m';
  }
  return '\u001B[36m';
}

function severitySymbol(style: CliStyle, severity: AuditDiagnostic['severity']): string {
  if (severity === 'error') {
    return style.red(SYMBOLS.error);
  }
  if (severity === 'warning') {
    return style.yellow(SYMBOLS.warning);
  }
  return style.cyan(SYMBOLS.info);
}

export function summaryLine(summary: AuditSummary, style: CliStyle): string {
  const parts = [
    `${summary.errors} error${summary.errors === 1 ? '' : 's'}`,
    `${summary.warnings} warning${summary.warnings === 1 ? '' : 's'}`,
    `${summary.info} info`,
  ];

  if (summary.suppressed > 0) {
    parts.push(`${summary.suppressed} suppressed`);
  }

  if (summary.parseErrors > 0) {
    parts.push(`${summary.parseErrors} parse error${summary.parseErrors === 1 ? '' : 's'}`);
  }

  const detail = parts.join(', ');

  return summary.errors > 0
    ? `${style.red(SYMBOLS.error)} Audit found ${detail} in ${summary.filesScanned} file${summary.filesScanned === 1 ? '' : 's'}.`
    : `${style.green(SYMBOLS.success)} Audit completed: ${detail} in ${summary.filesScanned} file${summary.filesScanned === 1 ? '' : 's'}.`;
}
