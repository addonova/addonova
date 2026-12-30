import { cryptoRules } from './crypto.ts';
import { domInjectionRules } from './dom-injection.ts';
import { dynamicExecutionRules } from './dynamic-execution.ts';
import { secretsRules } from './secrets.ts';
import { urlSecurityRules } from './url-security.ts';
import type { AuditRule } from '../../types.ts';

export const securityRules: readonly AuditRule[] = [
  ...dynamicExecutionRules,
  ...domInjectionRules,
  ...secretsRules,
  ...cryptoRules,
  ...urlSecurityRules,
];
