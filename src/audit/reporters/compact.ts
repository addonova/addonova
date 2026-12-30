import { compareDiagnostics } from '../severity.ts';
import type { AuditReport } from '../types.ts';

export function formatCompactReport(report: AuditReport): string {
  const lines = [...report.diagnostics]
    .sort(compareDiagnostics)
    .map(
      (diagnostic) =>
        `${diagnostic.filePath}:${diagnostic.line}:${diagnostic.column}: ${diagnostic.severity} [${diagnostic.ruleId}] ${diagnostic.message}`,
    );

  const { errors, warnings, info, suppressed, filesScanned } = report.summary;
  lines.push(
    `Audit: ${errors} errors, ${warnings} warnings, ${info} info, ${suppressed} suppressed in ${filesScanned} files`,
  );

  return lines.join('\n');
}
