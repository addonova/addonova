import type { AuditReport } from '../types.ts';

export function formatJsonReport(report: AuditReport): string {
  return JSON.stringify(report, null, 2);
}
