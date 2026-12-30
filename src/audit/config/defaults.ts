import type { AuditRuleMeta, AuditRuleSeverity } from '../types.ts';
import type { AuditPreset } from './schema.ts';

export const PRESET_NAMES: readonly AuditPreset[] = [
  'recommended',
  'security',
  'quality',
];

export function presetSeverity(
  preset: AuditPreset,
  meta: AuditRuleMeta,
): AuditRuleSeverity {
  if (preset === 'recommended') {
    return meta.defaultSeverity;
  }

  const isSecurityRule =
    meta.category === 'security' || meta.category === 'browser-extension';

  if (preset === 'security') {
    return isSecurityRule ? meta.defaultSeverity : 'off';
  }

  return isSecurityRule ? 'off' : meta.defaultSeverity;
}
