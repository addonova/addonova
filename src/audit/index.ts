export { runAudit, discoverAuditFiles } from './engine/auditor.ts';
export type { RunAuditResult } from './engine/auditor.ts';
export { AuditRuleRegistry, createRuleRegistry, createDefaultRegistry } from './engine/rule-registry.ts';
export { parseSuppressions, SuppressionIndex } from './engine/suppression.ts';
export type { SuppressionCheck } from './engine/suppression.ts';
export { AuditParser, isAuditSourceFile } from './parser/parser.ts';
export type { ParsedAuditFile, ParserInputFile } from './parser/parser.ts';
export { resolveAuditConfig } from './config/loader.ts';
export type { EffectiveRuleSetting, ResolvedAuditPlan } from './config/loader.ts';
export { validateAuditConfig, DEFAULT_AUDIT_IGNORE_PATTERNS } from './config/schema.ts';
export type {
  AddonovaAuditConfig,
  AuditOverrideConfig,
  AuditPreset,
  AuditRuleSetting,
  ResolvedAuditConfig,
} from './config/schema.ts';
export { formatStylishReport } from './reporters/stylish.ts';
export { formatJsonReport } from './reporters/json.ts';
export { formatCompactReport } from './reporters/compact.ts';
export { formatSarifReport } from './reporters/sarif.ts';
export type {
  AuditCategory,
  AuditConfidence,
  AuditDiagnostic,
  AuditFix,
  AuditFormat,
  AuditParseDiagnostic,
  AuditRelatedLocation,
  AuditReport,
  AuditRule,
  AuditRuleMeta,
  AuditRunOptions,
  AuditSeverity,
  AuditSourceFile,
  AuditSummary,
  AuditTextEdit,
} from './types.ts';
