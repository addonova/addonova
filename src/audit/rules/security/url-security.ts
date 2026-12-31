import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getNodeLocation,
  getStringValue,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

const DANGEROUS_SCHEME = /^\s*(?:(?:javascript|vbscript)\s*:|data\s*:\s*text\/html)/i;
const ALLOWED_HTTP_HOSTS = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?(?:[/?#]|$)/i;
const STANDARD_NAMESPACE_URIS = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/2000/xmlns/',
  'http://www.w3.org/XML/1998/namespace',
  'http://www.w3.org/1998/Math/MathML',
]);

export const noUnsafeUrlSchemeRule: AuditRule = {
  meta: {
    id: 'no-unsafe-url-scheme',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow executable URL schemes such as javascript: and data:text/html.',
    rationale: 'Executable URL schemes run script when assigned to href/src or passed to navigation APIs.',
    recommendation: 'Use https:// URLs or chrome-extension:// local resources only.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      if (
        node.kind !== SyntaxKind.StringLiteral &&
        node.kind !== SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        return;
      }
      const value = (node as Node & { text?: string }).text ?? '';
      if (!DANGEROUS_SCHEME.test(value)) {
        return;
      }
      context.report({
        message: 'Unsafe executable URL scheme detected; remove javascript:/data:text/html URLs.',
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'high',
      });
    });
  },
};

function isXmlnsName(node: Node | undefined): boolean {
  if (getStringValue(node) === 'xmlns') {
    return true;
  }
  if (node?.kind === SyntaxKind.JsxNamespacedName) {
    return getStringValue((node as Node & { namespace?: Node }).namespace) === 'xmlns';
  }
  return false;
}

function isNamespaceContext(node: Node): boolean {
  const parent = node.parent;
  if (parent === undefined) {
    return false;
  }

  if (parent.kind === SyntaxKind.JsxAttribute) {
    return isXmlnsName((parent as Node & { name?: Node }).name);
  }

  const call = getCallInfo(parent);
  if (call === undefined) {
    return false;
  }
  const index = call.arguments.indexOf(node);
  if (index === -1) {
    return false;
  }

  if (call.calleeName === 'createElementNS' || call.calleeName === 'setAttributeNS') {
    return index === 0;
  }

  if (call.calleeName === 'setAttribute' && index === 1) {
    const attribute = getStringValue(call.arguments[0]);
    return attribute === 'xmlns' || attribute?.startsWith('xmlns:') === true;
  }

  return false;
}

export const noInsecureHttpRule: AuditRule = {
  meta: {
    id: 'no-insecure-http',
    category: 'security',
    defaultSeverity: 'warning',
    description: 'Disallow plain http:// URLs outside loopback.',
    rationale: 'Extension MV3 CSP blocks remote http:// requests and they are vulnerable to MITM.',
    recommendation: 'Use https:// for all remote URLs.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      if (
        node.kind !== SyntaxKind.StringLiteral &&
        node.kind !== SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        return;
      }
      const value = (node as Node & { text?: string }).text ?? '';
      if (!/^http:\/\//i.test(value) || ALLOWED_HTTP_HOSTS.test(value)) {
        return;
      }
      if (STANDARD_NAMESPACE_URIS.has(value) || isNamespaceContext(node)) {
        return;
      }
      context.report({
        message: 'Plain http:// URL detected; use https:// instead.',
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'medium',
      });
    });
  },
};

export const noUnsafePostMessageRule: AuditRule = {
  meta: {
    id: 'no-unsafe-postmessage',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow window.postMessage() with a wildcard target origin.',
    rationale: 'A wildcard target origin broadcasts messages to any embedded or opener frame.',
    recommendation: 'Specify an exact targetOrigin such as "https://example.com" or chrome-extension:// id.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call === undefined || call.calleeName !== 'postMessage') {
        return;
      }
      if (call.isNew) {
        return;
      }

      const postMessagePath = call.calleePath;
      if (
        postMessagePath !== undefined &&
        !['postMessage', 'window.postMessage', 'self.postMessage', 'parent.postMessage', 'top.postMessage', 'opener.postMessage', 'globalThis.postMessage'].includes(
          postMessagePath,
        )
      ) {
        return;
      }

      const targetOrigin = call.arguments[1];
      const origin = getStringValue(targetOrigin);
      if (origin === '*') {
        context.report({
          message: 'Do not use "*" as targetOrigin in postMessage(); specify an exact origin.',
          node: targetOrigin ?? node,
          ...getNodeLocation(context.file, targetOrigin ?? node),
          confidence: 'high',
        });
      }
    });
  },
};

export const urlSecurityRules: readonly AuditRule[] = [
  noUnsafeUrlSchemeRule,
  noInsecureHttpRule,
  noUnsafePostMessageRule,
];
