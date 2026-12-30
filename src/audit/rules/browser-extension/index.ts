import { messagingRules } from './messaging.ts';
import { manifestRules } from './manifest.ts';
import type { AuditRule } from '../../types.ts';

export const browserExtensionRules: readonly AuditRule[] = [
  ...manifestRules,
  ...messagingRules,
];
