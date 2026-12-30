import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { getIdentifierName, getNodeLocation, walkAst } from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

const PROVIDER_TOKEN_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /^AKIA[0-9A-Z]{16}$/, label: 'AWS access key ID' },
  { pattern: /^gh[pousr]_[A-Za-z0-9_]{36,}$/, label: 'GitHub token' },
  { pattern: /^github_pat_[A-Za-z0-9_]{22,}$/, label: 'GitHub fine-grained token' },
  { pattern: /^sk_live_[A-Za-z0-9]{20,}$/, label: 'Stripe live secret key' },
  { pattern: /^xox[baprs]-[A-Za-z0-9-]{10,}$/, label: 'Slack token' },
  { pattern: /^AIza[0-9A-Za-z_-]{35}$/, label: 'Google API key' },
  { pattern: /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/, label: 'JWT' },
  { pattern: /^sk-[A-Za-z0-9_-]{32,}$/, label: 'API secret key' },
];

const SENSITIVE_NAME_PATTERN =
  /(api[_-]?key|secret|token|password|passwd|pwd|credential|private[_-]?key|auth[_-]?key|access[_-]?key)/i;

const PLACEHOLDER_PATTERN =
  /(placeholder|changeme|change[_-]?me|your[_-]|example|dummy|fake|sample|test[_-]?key|xxx|template|todo|fixme|\$\{|%s|<[^>]+>)/i;

const PRIVATE_KEY_PATTERN = /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/;

function isTestFile(relativePath: string): boolean {
  return (
    relativePath.includes('.test.') ||
    relativePath.includes('.spec.') ||
    relativePath.includes('__tests__') ||
    relativePath.includes('/fixtures/')
  );
}

function detectProviderToken(value: string): string | undefined {
  for (const { pattern, label } of PROVIDER_TOKEN_PATTERNS) {
    if (pattern.test(value)) {
      return label;
    }
  }
  return undefined;
}

function looksHighEntropy(value: string): boolean {
  if (value.length < 12 || /\s/.test(value) || /^[a-z][a-z0-9-]*$/.test(value)) {
    return false;
  }
  const classes = [
    /[a-z]/.test(value),
    /[A-Z]/.test(value),
    /[0-9]/.test(value),
    /[^A-Za-z0-9]/.test(value),
  ].filter(Boolean).length;
  return classes >= 2 && new Set(value).size >= 8;
}

export const noHardcodedSecretsRule: AuditRule = {
  meta: {
    id: 'no-hardcoded-secrets',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow hardcoded API keys, tokens, and passwords.',
    rationale: 'Secrets in extension source are readable by anyone who unpacks the CRX/ZIP.',
    recommendation: 'Load secrets at runtime from a trusted backend or browser.storage with encryption.',
  },
  check(context) {
    if (isTestFile(context.file.relativePath)) {
      return;
    }

    const root = context.file.sourceFile as unknown as Node;
    const reported = new Set<number>();

    walkAst(root, (node) => {
      if (
        node.kind !== SyntaxKind.StringLiteral &&
        node.kind !== SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        return;
      }

      const value = (node as Node & { text?: string }).text ?? '';
      const provider = detectProviderToken(value);
      const parent = node.parent;
      const parentKey =
        parent !== undefined && parent.kind === SyntaxKind.PropertyAssignment
          ? getIdentifierName((parent as Node & { name: Node }).name)
          : parent !== undefined && parent.kind === SyntaxKind.VariableDeclaration
            ? getIdentifierName((parent as Node & { name: Node }).name)
            : undefined;

      const isSensitiveContext =
        parentKey !== undefined && SENSITIVE_NAME_PATTERN.test(parentKey);

      if (
        provider === undefined &&
        !(isSensitiveContext && looksHighEntropy(value) && !PLACEHOLDER_PATTERN.test(value))
      ) {
        return;
      }

      const start = node.getStart();
      if (reported.has(start)) {
        return;
      }
      reported.add(start);

      context.report({
        message: `Possible hardcoded secret${provider === undefined ? '' : ` (${provider})`}; move it out of source code.`,
        node,
        ...getNodeLocation(context.file, node),
        confidence: provider === undefined ? 'medium' : 'high',
      });
    });
  },
};

export const noHardcodedPrivateKeysRule: AuditRule = {
  meta: {
    id: 'no-hardcoded-private-keys',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow embedded PEM private keys.',
    rationale: 'Private keys committed to source control must be treated as compromised.',
    recommendation: 'Rotate the key and store it in a secure server-side secret store.',
  },
  check(context) {
    if (isTestFile(context.file.relativePath)) {
      return;
    }

    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      if (
        node.kind !== SyntaxKind.StringLiteral &&
        node.kind !== SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        return;
      }
      const value = (node as Node & { text?: string }).text ?? '';
      if (!PRIVATE_KEY_PATTERN.test(value)) {
        return;
      }
      context.report({
        message: 'Embedded PEM private key detected; rotate and remove it immediately.',
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'high',
      });
    });
  },
};

export const secretsRules: readonly AuditRule[] = [
  noHardcodedSecretsRule,
  noHardcodedPrivateKeysRule,
];
