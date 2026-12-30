import type { AuditRuleRegistry } from '../engine/rule-registry.ts';
import { severityRank } from '../severity.ts';
import type {
  AuditCategory,
  AuditRuleSeverity,
  AuditSeverity,
} from '../types.ts';
import {
  auditConfigError,
  DEFAULT_AUDIT_IGNORE_PATTERNS,
  normalizeRuleSetting,
  validateAuditConfig,
} from './schema.ts';
import type {
  AddonovaAuditConfig,
  ResolvedAuditConfig,
  ResolvedAuditRuleSetting,
} from './schema.ts';
import { presetSeverity } from './defaults.ts';

export interface ResolveAuditConfigOptions {
  readonly userConfig?: AddonovaAuditConfig;
  readonly registry: AuditRuleRegistry;
  readonly cli?: {
    readonly categories?: readonly AuditCategory[];
    readonly rules?: readonly string[];
    readonly severity?: AuditSeverity;
    readonly failOn?: 'error' | 'warning' | 'never';
    readonly noCache?: boolean;
  };
}

export interface EffectiveRuleSetting {
  readonly severity: Exclude<AuditRuleSeverity, 'off'>;
  readonly options: Readonly<Record<string, unknown>>;
}

export interface ResolvedAuditPlan {
  readonly config: ResolvedAuditConfig;
  readonly activeRules: ReadonlyMap<string, EffectiveRuleSetting>;
}

export function resolveAuditConfig(
  options: ResolveAuditConfigOptions,
): ResolvedAuditPlan {
  const userConfig = validateAuditConfig(options.userConfig);
  const cli = options.cli;
  const registry = options.registry;

  if (cli?.rules !== undefined) {
    for (const ruleId of cli.rules) {
      if (!registry.has(ruleId)) {
        throw auditConfigError(
          'ADDONOVA_AUDIT_UNKNOWN_RULE',
          `Unknown audit rule "${ruleId}".`,
          'Run "addonova --help" or check the audit rule reference for valid rule IDs.',
        );
      }
    }
  }

  const presets =
    userConfig.extends === undefined
      ? (['recommended'] as const)
      : Array.isArray(userConfig.extends)
        ? userConfig.extends
        : [userConfig.extends];

  const presetRules: Record<string, AuditRuleSeverity> = {};

  for (const meta of registry.meta()) {
    let severity: AuditRuleSeverity = 'off';

    for (const preset of presets) {
      const candidate = presetSeverity(preset, meta);
      if (severityRank(candidate) > severityRank(severity)) {
        severity = candidate;
      }
    }

    presetRules[meta.id] = severity;
  }

  const rules: Record<string, ResolvedAuditRuleSetting> = {};

  for (const meta of registry.meta()) {
    rules[meta.id] = { severity: presetRules[meta.id] ?? 'off', options: {} };
  }

  for (const [ruleId, setting] of Object.entries(userConfig.rules ?? {})) {
    rules[ruleId] = normalizeRuleSetting(setting, ruleId);
  }

  const overrides: ResolvedAuditConfig['overrides'] = (userConfig.overrides ?? []).map(
    (override) => ({
      files: Array.isArray(override.files) ? [...override.files] : [override.files],
      rules: Object.fromEntries(
        Object.entries(override.rules ?? {}).map(([ruleId, setting]) => [
          ruleId,
          normalizeRuleSetting(setting, ruleId),
        ]),
      ),
    }),
  );

  const config: ResolvedAuditConfig = {
    presetRules,
    rules,
    ignorePatterns: [
      ...DEFAULT_AUDIT_IGNORE_PATTERNS,
      ...(userConfig.ignorePatterns ?? []),
    ],
    overrides,
    failOn: cli?.failOn ?? userConfig.failOn ?? 'error',
    cache: cli?.noCache === true ? false : (userConfig.cache ?? true),
  };

  const activeRules = new Map<string, EffectiveRuleSetting>();

  for (const meta of registry.meta()) {
    let severity = config.rules[meta.id]?.severity ?? 'off';

    if (cli?.categories !== undefined && cli.categories.length > 0) {
      if (!cli.categories.includes(meta.category)) {
        severity = 'off';
      }
    }

    if (cli?.rules !== undefined) {
      severity = cli.rules.includes(meta.id) ? severity : 'off';
      if (severity === 'off' && cli.rules.includes(meta.id)) {
        severity = meta.defaultSeverity === 'off' ? 'warning' : meta.defaultSeverity;
      }
    }

    if (severity === 'off') {
      continue;
    }

    if (cli?.severity !== undefined && severityRank(severity) < severityRank(cli.severity)) {
      continue;
    }

    activeRules.set(meta.id, {
      severity,
      options: config.rules[meta.id]?.options ?? {},
    });
  }

  return { config, activeRules };
}
