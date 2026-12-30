import { getNodeLocation } from '../parser/ast-utils.ts';
import { lineAndColumn } from '../parser/parser.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';
import type {
  AuditCategory,
  AuditDiagnostic,
  AuditReportInput,
  AuditRuleMeta,
  AuditSeverity,
} from '../types.ts';

export function buildDiagnostic(
  file: ParsedAuditFile,
  meta: AuditRuleMeta,
  severity: AuditSeverity,
  input: AuditReportInput,
  relativePath: string,
): AuditDiagnostic {
  const location =
    input.node !== undefined
      ? getNodeLocation(file, input.node)
      : input.line !== undefined && input.column !== undefined
        ? {
            line: input.line,
            column: input.column,
            endLine: input.endLine,
            endColumn: input.endColumn,
          }
        : (() => {
            const start = lineAndColumn(file.sourceFile, 0);
            return {
              line: start.line,
              column: start.column,
              endLine: undefined,
              endColumn: undefined,
            };
          })();

  const recommendation = input.recommendation ?? meta.recommendation;

  return {
    ruleId: meta.id,
    severity,
    category: meta.category,
    message: input.message,
    filePath: relativePath,
    line: location.line,
    column: location.column,
    ...(location.endLine === undefined ? {} : { endLine: location.endLine }),
    ...(location.endColumn === undefined ? {} : { endColumn: location.endColumn }),
    ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
    ...(recommendation.length > 0 ? { recommendation } : {}),
    ...(meta.documentationUrl === undefined
      ? {}
      : { documentationUrl: meta.documentationUrl }),
    ...(input.relatedLocations === undefined || input.relatedLocations.length === 0
      ? {}
      : { relatedLocations: input.relatedLocations }),
    ...(input.fix === undefined ? {} : { fix: input.fix }),
  };
}

export function buildParseDiagnostic(
  relativePath: string,
  parseDiagnostic: ParsedAuditFile['parseDiagnostics'][number],
): AuditDiagnostic {
  const category: AuditCategory = 'parse';

  return {
    ruleId: 'parse-error',
    severity: 'error',
    category,
    message: `Failed to parse source file: ${parseDiagnostic.message} (TS${parseDiagnostic.code})`,
    filePath: relativePath,
    line: parseDiagnostic.line,
    column: parseDiagnostic.column,
    confidence: 'high',
    recommendation: 'Fix the syntax error so the file can be analyzed.',
  };
}
