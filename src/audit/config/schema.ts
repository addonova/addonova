import { AddonovaError } from '../../core/errors.ts';
import { AUDIT_RULE_SEVERITIES, isAuditRuleSeverity } from '../severity.ts';
import type { AuditRuleSeverity } from '../types.ts';

export type AuditPreset = 'recommended' | 'security' | 'quality';

export type AuditRuleSetting =
  | AuditRuleSeverity
  | {
      readonly severity: AuditRuleSeverity;
      readonly options?: Readonly<Record<string, unknown>>;
    };

export interface AuditOverrideConfig {
  readonly files: string | readonly string[];
  readonly rules?: Readonly<Record<string, AuditRuleSetting>>;
}

export interface AddonovaAuditConfig {
  readonly extends?: AuditPreset | readonly AuditPreset[];
  readonly rules?: Readonly<Record<string, AuditRuleSetting>>;
  readonly ignorePatterns?: readonly string[];
  readonly overrides?: readonly AuditOverrideConfig[];
  readonly failOn?: 'error' | 'warning' | 'never';
  readonly cache?: boolean;
}

export interface ResolvedAuditRuleSetting {
  readonly severity: AuditRuleSeverity;
  readonly options: Readonly<Record<string, unknown>>;
}

export interface ResolvedAuditConfig {
  readonly presetRules: Readonly<Record<string, AuditRuleSeverity>>;
  readonly rules: Readonly<Record<string, ResolvedAuditRuleSetting>>;
  readonly ignorePatterns: readonly string[];
  readonly overrides: readonly {
    readonly files: readonly string[];
    readonly rules: Readonly<Record<string, ResolvedAuditRuleSetting>>;
  }[];
  readonly failOn: 'error' | 'warning' | 'never';
  readonly cache: boolean;
}

export const DEFAULT_AUDIT_IGNORE_PATTERNS = [
  'dist/**',
  'coverage/**',
  'node_modules/**',
  '.git/**',
] as const;

export const AUDIT_PRESETS = ['recommended', 'security', 'quality'] as const;

export function isAuditPreset(value: unknown): value is AuditPreset {
  return (AUDIT_PRESETS as readonly string[]).includes(String(value));
}

export function normalizeRuleSetting(
  value: unknown,
  ruleId: string,
): ResolvedAuditRuleSetting {
  if (isAuditRuleSeverity(value)) {
    return { severity: value, options: {} };
  }

  if (isRecord(value)) {
    if (!isAuditRuleSeverity(value.severity)) {
      throw auditConfigError(
        'ADDONOVA_AUDIT_RULE_INVALID',
        `Invalid severity for rule "${ruleId}".`,
        `Use one of: ${AUDIT_RULE_SEVERITIES.join(', ')}.`,
      );
    }

    if (value.options !== undefined && !isRecord(value.options)) {
      throw auditConfigError(
        'ADDONOVA_AUDIT_RULE_INVALID',
        `Options for rule "${ruleId}" must be an object.`,
        'Provide rule options as a plain object.',
      );
    }

    return {
      severity: value.severity,
      options: (value.options as Readonly<Record<string, unknown>>) ?? {},
    };
  }

  throw auditConfigError(
    'ADDONOVA_AUDIT_RULE_INVALID',
    `Invalid configuration for rule "${ruleId}".`,
    `Use one of: ${AUDIT_RULE_SEVERITIES.join(', ')}, or an object with "severity" and "options".`,
  );
}

export function validateAuditConfig(value: unknown): AddonovaAuditConfig {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    throw auditConfigError(
      'ADDONOVA_AUDIT_CONFIG_INVALID',
      'The "audit" configuration must be an object.',
      'Set "audit" to an object with presets, rules, ignorePatterns, overrides, or failOn.',
    );
  }

  const presets = value.extends;

  if (presets !== undefined) {
    const list = Array.isArray(presets) ? presets : [presets];

    for (const preset of list) {
      if (!isAuditPreset(preset)) {
        throw auditConfigError(
          'ADDONOVA_AUDIT_CONFIG_INVALID',
          `Unknown audit preset "${String(preset)}".`,
          `Use one of: ${AUDIT_PRESETS.join(', ')}.`,
        );
      }
    }
  }

  if (value.rules !== undefined && !isRecord(value.rules)) {
    throw auditConfigError(
      'ADDONOVA_AUDIT_CONFIG_INVALID',
      'The "audit.rules" value must be an object.',
      'Map rule IDs to severities or { severity, options } objects.',
    );
  }

  if (
    value.ignorePatterns !== undefined &&
    (!Array.isArray(value.ignorePatterns) ||
      !value.ignorePatterns.every((item) => typeof item === 'string'))
  ) {
    throw auditConfigError(
      'ADDONOVA_AUDIT_CONFIG_INVALID',
      'The "audit.ignorePatterns" value must be an array of strings.',
      'Use glob patterns such as "dist/**" or "generated/**".',
    );
  }

  if (value.overrides !== undefined) {
    if (!Array.isArray(value.overrides)) {
      throw auditConfigError(
        'ADDONOVA_AUDIT_CONFIG_INVALID',
        'The "audit.overrides" value must be an array.',
        'Provide file-specific overrides as an array of { files, rules } objects.',
      );
    }

    for (const override of value.overrides) {
      if (!isRecord(override)) {
        throw auditConfigError(
          'ADDONOVA_AUDIT_CONFIG_INVALID',
          'Each audit override must be an object.',
          'Provide { files, rules } for each override.',
        );
      }

      if (
        typeof override.files === 'string'
          ? override.files.length === 0
          : !Array.isArray(override.files) ||
            override.files.length === 0 ||
            !override.files.every((item) => typeof item === 'string')
      ) {
        throw auditConfigError(
          'ADDONOVA_AUDIT_CONFIG_INVALID',
          'Each audit override requires at least one "files" glob pattern.',
          'Provide a glob string or an array of glob strings.',
        );
      }

      if (override.rules !== undefined && !isRecord(override.rules)) {
        throw auditConfigError(
          'ADDONOVA_AUDIT_CONFIG_INVALID',
          'Override "rules" must be an object.',
          'Map rule IDs to severities or { severity, options } objects.',
        );
      }
    }
  }

  if (
    value.failOn !== undefined &&
    value.failOn !== 'error' &&
    value.failOn !== 'warning' &&
    value.failOn !== 'never'
  ) {
    throw auditConfigError(
      'ADDONOVA_AUDIT_CONFIG_INVALID',
      `Invalid audit "failOn" value "${String(value.failOn)}".`,
      'Use "error", "warning", or "never".',
    );
  }

  if (value.cache !== undefined && typeof value.cache !== 'boolean') {
    throw auditConfigError(
      'ADDONOVA_AUDIT_CONFIG_INVALID',
      'Audit "cache" must be a boolean.',
      'Set "cache" to true or false.',
    );
  }

  if (value.rules !== undefined) {
    for (const [ruleId, setting] of Object.entries(value.rules)) {
      normalizeRuleSetting(setting, ruleId);
    }
  }

  for (const override of value.overrides ?? []) {
    if (override.rules !== undefined) {
      for (const [ruleId, setting] of Object.entries(override.rules)) {
        normalizeRuleSetting(setting, ruleId);
      }
    }
  }

  return value as unknown as AddonovaAuditConfig;
}

export function auditConfigError(
  code: string,
  message: string,
  suggestion?: string,
): AddonovaError {
  return new AddonovaError({
    code,
    severity: 'error',
    message,
    ...(suggestion === undefined ? {} : { suggestion }),
  });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
