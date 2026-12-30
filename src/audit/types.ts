import type { Node } from 'typescript/ast';

import type { AddonovaAuditConfig } from './config/schema.ts';
import type { ParsedSourceFile } from './parser/parser.ts';

export type AuditSeverity = 'error' | 'warning' | 'info';
export type AuditRuleSeverity = 'off' | AuditSeverity;
export type AuditCategory =
  | 'security'
  | 'browser-extension'
  | 'reliability'
  | 'quality'
  | 'performance'
  | 'parse';
export type AuditConfidence = 'high' | 'medium' | 'low';
export type AuditFormat = 'stylish' | 'json' | 'compact' | 'sarif';

export interface AuditRelatedLocation {
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

export interface AuditTextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface AuditFix {
  readonly description: string;
  readonly edits: readonly AuditTextEdit[];
}

export interface AuditDiagnostic {
  readonly ruleId: string;
  readonly severity: AuditSeverity;
  readonly category: AuditCategory;
  readonly message: string;
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly confidence?: AuditConfidence;
  readonly recommendation?: string;
  readonly documentationUrl?: string;
  readonly relatedLocations?: readonly AuditRelatedLocation[];
  readonly fix?: AuditFix;
  readonly suppressed?: boolean;
  readonly suppressionReason?: string;
}

export interface AuditSourceFile {
  readonly filePath: string;
  readonly relativePath: string;
  readonly text: string;
  readonly sourceFile: ParsedSourceFile;
  readonly parseDiagnostics: readonly AuditParseDiagnostic[];
}

export interface AuditParseDiagnostic {
  readonly code: number;
  readonly message: string;
  readonly line: number;
  readonly column: number;
}

export interface AuditRuleMeta {
  readonly id: string;
  readonly category: AuditCategory;
  readonly defaultSeverity: AuditRuleSeverity;
  readonly description: string;
  readonly rationale: string;
  readonly recommendation: string;
  readonly documentationUrl?: string;
  readonly fixable?: boolean;
  readonly experimental?: boolean;
}

export interface AuditRuleOptions {
  [key: string]: unknown;
}

export interface AuditRule {
  readonly meta: AuditRuleMeta;
  check(context: AuditRuleContext): void;
}

export interface AuditRuleContext {
  readonly file: AuditSourceFile;
  readonly config: AddonovaAuditConfig;
  readonly options: AuditRuleOptions;
  readonly manifest?: Readonly<Record<string, unknown>> | undefined;
  readonly manifestVersion?: 2 | 3 | undefined;
  report(diagnostic: AuditReportInput): void;
}

export interface AuditReportInput {
  readonly message: string;
  readonly node?: Node;
  readonly line?: number;
  readonly column?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly confidence?: AuditConfidence;
  readonly recommendation?: string;
  readonly relatedLocations?: readonly AuditRelatedLocation[];
  readonly fix?: AuditFix;
}

export interface AuditSuppression {
  readonly ruleId: string;
  readonly reason?: string;
  readonly expiresOn?: string;
  readonly line: number;
  readonly column: number;
  readonly kind: 'next-line' | 'disable' | 'enable';
}

export interface AuditSummary {
  readonly errors: number;
  readonly warnings: number;
  readonly info: number;
  readonly suppressed: number;
  readonly filesScanned: number;
  readonly parseErrors: number;
}

export interface AuditReport {
  readonly version: 1;
  readonly diagnostics: readonly AuditDiagnostic[];
  readonly summary: AuditSummary;
  readonly failOn: 'error' | 'warning' | 'never';
  readonly maxWarnings?: number;
  readonly ok: boolean;
}

export interface AuditRunOptions {
  readonly cwd: string;
  readonly root: string;
  readonly config?: AddonovaAuditConfig;
  readonly targets?: readonly string[];
  readonly categories?: readonly AuditCategory[];
  readonly rules?: readonly string[];
  readonly severity?: AuditSeverity;
  readonly format?: AuditFormat;
  readonly fix?: boolean;
  readonly fixDryRun?: boolean;
  readonly noCache?: boolean;
  readonly changed?: boolean;
  readonly maxWarnings?: number;
  readonly failOn?: 'error' | 'warning' | 'never';
  readonly showSuppressions?: boolean;
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly manifestVersion?: 2 | 3;
}
