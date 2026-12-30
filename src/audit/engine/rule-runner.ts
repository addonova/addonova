import type { ResolvedAuditPlan } from '../config/loader.ts';
import { buildParseDiagnostic } from './diagnostics.ts';
import { createRuleContext, resolveRuleOptions, resolveRuleSeverity } from './context.ts';
import type { AuditRuleRegistry } from './rule-registry.ts';
import { parseSuppressions, SuppressionIndex } from './suppression.ts';
import type { AuditDiagnostic } from '../types.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';

export function runRulesOnFile(
  file: ParsedAuditFile,
  relativePath: string,
  registry: AuditRuleRegistry,
  plan: ResolvedAuditPlan,
  options?: { readonly showSuppressions?: boolean },
): readonly AuditDiagnostic[] {
  const diagnostics: AuditDiagnostic[] = [];

  for (const parseDiagnostic of file.parseDiagnostics) {
    diagnostics.push(buildParseDiagnostic(relativePath, parseDiagnostic));
  }

  const lineCount = file.text.split('\n').length;
  const suppressions = new SuppressionIndex(parseSuppressions(file), lineCount);

  for (const [ruleId, setting] of plan.activeRules) {
    const rule = registry.get(ruleId);

    if (rule === undefined) {
      continue;
    }

    const severity = resolveRuleSeverity(plan.config, relativePath, ruleId);
    const ruleOptions = {
      ...setting.options,
      ...resolveRuleOptions(plan.config, relativePath, ruleId),
    };

    const sink = (diagnostic: AuditDiagnostic): void => {
      const check = suppressions.check(diagnostic.ruleId, diagnostic.line);
      if (check.suppressed) {
        if (options?.showSuppressions === true) {
          diagnostics.push({
            ...diagnostic,
            suppressed: true,
            ...(check.reason === undefined ? {} : { suppressionReason: check.reason }),
          });
        }
        return;
      }
      diagnostics.push(diagnostic);
    };

    try {
      rule.check(
        createRuleContext(
          file,
          relativePath,
          rule,
          severity,
          ruleOptions,
          plan.config,
          sink,
        ),
      );
    } catch (error) {
      diagnostics.push({
        ruleId: 'internal-error',
        severity: 'error',
        category: 'parse',
        message: `Rule "${ruleId}" failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        filePath: relativePath,
        line: 1,
        column: 1,
        confidence: 'high',
        recommendation: 'Report this issue with the source snippet that triggered it.',
      });
    }
  }

  return diagnostics;
}
