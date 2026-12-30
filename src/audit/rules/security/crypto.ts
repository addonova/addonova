import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getIdentifierName,
  getNodeLocation,
  getStaticMemberPath,
  getStringValue,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

const WEAK_HASH_ALGORITHMS = /^(md5|sha1|sha-1|des|3des|des-ede3|rc4|rc2)$/i;
const LOG_CALLEES = new Set([
  'console.log',
  'console.debug',
  'console.info',
  'console.warn',
  'console.error',
  'console.trace',
]);
const SENSITIVE_LOG_PATTERN =
  /(password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie|private[_-]?key|credential|session[_-]?id)/i;
const SENSITIVE_NAME_PATTERN =
  /(token|secret|password|passwd|key|session|nonce|salt|iv|auth|credential)/i;

export const noWeakCryptoRule: AuditRule = {
  meta: {
    id: 'no-weak-crypto',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow broken hash and cipher algorithms.',
    rationale: 'MD5, SHA-1, DES, and RC4 are cryptographically broken.',
    recommendation: 'Use SHA-256/SHA-512 for hashing and AES-GCM via Web Crypto for encryption.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    const weakApiPaths = new Set([
      'crypto.createHash',
      'crypto.createHmac',
      'crypto.createCipher',
      'crypto.createCipheriv',
      'node:crypto.createHash',
      'node:crypto.createHmac',
      'node:crypto.createCipher',
      'node:crypto.createCipheriv',
    ]);

    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call === undefined) {
        return;
      }

      if (call.calleePath !== undefined && weakApiPaths.has(call.calleePath)) {
        const algorithmNode = call.arguments[0];
        const algorithm = getStringValue(algorithmNode);
        if (
          algorithmNode !== undefined &&
          algorithm !== undefined &&
          WEAK_HASH_ALGORITHMS.test(algorithm)
        ) {
          context.report({
            message: `Weak cryptographic algorithm "${algorithm}" is not recommended.`,
            node: algorithmNode,
            ...getNodeLocation(context.file, algorithmNode),
            confidence: 'high',
          });
        }
      }

      if (call.calleePath === 'crypto.subtle.digest') {
        const algorithmNode = call.arguments[0];
        const algorithm = getStringValue(algorithmNode);
        if (
          algorithmNode !== undefined &&
          algorithm !== undefined &&
          /^(MD5|SHA-1)$/i.test(algorithm)
        ) {
          context.report({
            message: `Weak digest algorithm "${algorithm}" in crypto.subtle.digest().`,
            node: algorithmNode,
            ...getNodeLocation(context.file, algorithmNode),
            confidence: 'high',
          });
        }
      }
    });
  },
};

export const noInsecureRandomRule: AuditRule = {
  meta: {
    id: 'no-insecure-random',
    category: 'security',
    defaultSeverity: 'warning',
    description: 'Disallow Math.random() for security-sensitive values.',
    rationale: 'Math.random() is not cryptographically secure and is predictable.',
    recommendation: 'Use crypto.getRandomValues() for tokens, IDs, salts, and nonces.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (
        call?.calleePath !== 'Math.random' &&
        call?.calleePath !== 'globalThis.Math.random'
      ) {
        return;
      }

      let usesSensitiveName = false;
      let current: Node | undefined = node.parent;
      let depth = 0;
      while (current !== undefined && depth < 6 && !usesSensitiveName) {
        if (current.kind === SyntaxKind.VariableDeclaration) {
          const name = getIdentifierName((current as Node & { name: Node }).name);
          usesSensitiveName = name !== undefined && SENSITIVE_NAME_PATTERN.test(name);
          break;
        }
        if (current.kind === SyntaxKind.BinaryExpression) {
          const op = (current as Node & { operatorToken: Node }).operatorToken.kind;
          if (op === SyntaxKind.EqualsToken || op === SyntaxKind.PlusEqualsToken) {
            const left = (current as Node & { left: Node }).left;
            const name = getIdentifierName(left);
            const path = getStaticMemberPath(left);
            usesSensitiveName =
              (name !== undefined && SENSITIVE_NAME_PATTERN.test(name)) ||
              (path !== undefined && SENSITIVE_NAME_PATTERN.test(path));
            if (usesSensitiveName) break;
          }
        }
        if (
          current.kind === SyntaxKind.PropertyAssignment ||
          current.kind === SyntaxKind.PropertyDeclaration
        ) {
          const name = getIdentifierName((current as Node & { name: Node }).name);
          usesSensitiveName = name !== undefined && SENSITIVE_NAME_PATTERN.test(name);
          if (usesSensitiveName) break;
        }
        if (current.kind === SyntaxKind.CallExpression) {
          const argCall = getCallInfo(current);
          if (
            argCall?.calleeName !== undefined &&
            SENSITIVE_NAME_PATTERN.test(argCall.calleeName)
          ) {
            usesSensitiveName = true;
            break;
          }
        }
        current = current.parent;
        depth += 1;
      }

      if (!usesSensitiveName) {
        return;
      }

      context.report({
        message: 'Do not use Math.random() to generate security-sensitive values.',
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'medium',
      });
    });
  },
};

export const noSensitiveDataLoggingRule: AuditRule = {
  meta: {
    id: 'no-sensitive-data-logging',
    category: 'security',
    defaultSeverity: 'warning',
    description: 'Disallow logging credentials, tokens, or cookies.',
    rationale: 'Extension console logs are exposed in developer tools and diagnostic reports.',
    recommendation: 'Redact sensitive fields before logging or remove the log statement.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath === undefined || !LOG_CALLEES.has(call.calleePath)) {
        return;
      }

      for (const argument of call.arguments) {
        const path = getStaticMemberPath(argument);
        const name = getIdentifierName(argument);
        const candidate = path ?? name;
        if (candidate !== undefined && SENSITIVE_LOG_PATTERN.test(candidate)) {
          context.report({
            message: `Avoid logging potentially sensitive value "${candidate}".`,
            node: argument,
            ...getNodeLocation(context.file, argument),
            confidence: 'medium',
          });
        }
      }
    });
  },
};

export const cryptoRules: readonly AuditRule[] = [
  noWeakCryptoRule,
  noInsecureRandomRule,
  noSensitiveDataLoggingRule,
];
