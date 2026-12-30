import { matchesAny } from '../../core/glob.ts';
import type { ResolvedAuditConfig } from '../config/schema.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';
import type {
  AuditReportInput,
  AuditRule,
  AuditRuleOptions,
  AuditSeverity,
} from '../types.ts';
import { buildDiagnostic } from './diagnostics.ts';
import type { AuditRuleContext } from '../types.ts';

export function createRuleContext(
  file: ParsedAuditFile,
  relativePath: string,
  rule: AuditRule,
  severity: AuditSeverity,
  options: AuditRuleOptions,
  config: ResolvedAuditConfig,
  sink: (diagnostic: ReturnType<typeof buildDiagnostic>) => void,
): AuditRuleContext {
  return {
    file: {
      filePath: file.filePath,
      relativePath,
      text: file.text,
      sourceFile: file.sourceFile,
      parseDiagnostics: file.parseDiagnostics,
    },
    config,
    options,
    report(input: AuditReportInput) {
      sink(
        buildDiagnostic(file, rule.meta, severity, input, relativePath),
      );
    },
  };
}

export function resolveRuleSeverity(
  config: ResolvedAuditConfig,
  relativePath: string,
  ruleId: string,
): 'error' | 'warning' | 'info' {
  let severity = config.rules[ruleId]?.severity ?? 'off';

  const normalized = relativePath.replace(/\\/g, '/');

  for (const override of config.overrides) {
    if (matchesAny(normalized, override.files)) {
      const candidate = override.rules[ruleId]?.severity;
      if (candidate !== undefined) {
        severity = candidate;
      }
    }
  }

  return severity === 'off' ? 'warning' : severity;
}

export function resolveRuleOptions(
  config: ResolvedAuditConfig,
  relativePath: string,
  ruleId: string,
): AuditRuleOptions {
  let options: AuditRuleOptions = config.rules[ruleId]?.options ?? {};
  const normalized = relativePath.replace(/\\/g, '/');

  for (const override of config.overrides) {
    if (matchesAny(normalized, override.files)) {
      const candidate = override.rules[ruleId];
      if (candidate !== undefined) {
        options = { ...options, ...candidate.options };
      }
    }
  }

  return options;
}
