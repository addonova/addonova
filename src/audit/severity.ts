import type { AuditRuleSeverity, AuditSeverity } from './types.ts';

const SEVERITY_RANK: Readonly<Record<AuditRuleSeverity, number>> = {
  off: 0,
  info: 1,
  warning: 2,
  error: 3,
};

export const AUDIT_SEVERITIES = ['info', 'warning', 'error'] as const;
export const AUDIT_RULE_SEVERITIES = ['off', ...AUDIT_SEVERITIES] as const;

export function isAuditSeverity(value: unknown): value is AuditSeverity {
  return value === 'error' || value === 'warning' || value === 'info';
}

export function isAuditRuleSeverity(value: unknown): value is AuditRuleSeverity {
  return value === 'off' || isAuditSeverity(value);
}

export function severityRank(severity: AuditRuleSeverity): number {
  return SEVERITY_RANK[severity];
}

export function exceedsThreshold(
  severity: AuditSeverity,
  threshold: 'error' | 'warning' | 'never',
): boolean {
  if (threshold === 'never') {
    return false;
  }

  return severityRank(severity) >= severityRank(threshold);
}

export function compareDiagnostics(
  left: { filePath: string; line: number; column: number; ruleId: string },
  right: { filePath: string; line: number; column: number; ruleId: string },
): number {
  return (
    left.filePath.localeCompare(right.filePath) ||
    left.line - right.line ||
    left.column - right.column ||
    left.ruleId.localeCompare(right.ruleId)
  );
}
