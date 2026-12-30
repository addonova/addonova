import { securityRules } from '../rules/security/index.ts';
import { browserExtensionRules } from '../rules/browser-extension/index.ts';
import { reliabilityRules } from '../rules/reliability/index.ts';
import { qualityRules } from '../rules/quality/index.ts';
import { performanceRules } from '../rules/performance/index.ts';
import type { AuditRule, AuditRuleMeta } from '../types.ts';

export class AuditRuleRegistry {
  private readonly rules = new Map<string, AuditRule>();

  register(rule: AuditRule): void {
    const id = rule.meta.id;

    if (!/^[a-z][a-z0-9-]*$/.test(id)) {
      throw new Error(`Invalid audit rule id "${id}".`);
    }

    if (this.rules.has(id)) {
      throw new Error(`Duplicate audit rule id "${id}".`);
    }

    this.rules.set(id, rule);
  }

  registerAll(rules: readonly AuditRule[]): void {
    for (const rule of rules) {
      this.register(rule);
    }
  }

  get(id: string): AuditRule | undefined {
    return this.rules.get(id);
  }

  has(id: string): boolean {
    return this.rules.has(id);
  }

  list(): readonly AuditRule[] {
    return [...this.rules.values()].sort((a, b) =>
      a.meta.id.localeCompare(b.meta.id),
    );
  }

  meta(): readonly AuditRuleMeta[] {
    return this.list().map((rule) => rule.meta);
  }

  get size(): number {
    return this.rules.size;
  }
}

export function createRuleRegistry(rules: readonly AuditRule[] = []): AuditRuleRegistry {
  const registry = new AuditRuleRegistry();
  registry.registerAll(rules);
  return registry;
}

export function createDefaultRegistry(): AuditRuleRegistry {
  return createRuleRegistry([
    ...securityRules,
    ...browserExtensionRules,
    ...reliabilityRules,
    ...qualityRules,
    ...performanceRules,
  ]);
}
