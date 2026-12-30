import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getNodeLocation,
  getStaticMemberPath,
  unwrapExpression,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

function functionBody(node: Node): Node | undefined {
  const fn = node as Node & { body?: Node };
  return fn.body;
}

function isFunctionLike(node: Node | undefined): boolean {
  if (node === undefined) return false;
  return (
    node.kind === SyntaxKind.FunctionExpression ||
    node.kind === SyntaxKind.ArrowFunction ||
    node.kind === SyntaxKind.FunctionDeclaration
  );
}

function containsSenderValidation(body: Node): boolean {
  let found = false;
  walkAst(body, (node) => {
    if (found) return;
    const path = getStaticMemberPath(node);
    if (path !== undefined && /sender\.(id|url|origin|tab)/.test(path)) {
      found = true;
    }
  });
  return found;
}

function containsPayloadValidation(body: Node): boolean {
  let found = false;
  walkAst(body, (node) => {
    if (found) return;
    if (node.kind === SyntaxKind.IfStatement) {
      found = true;
      return;
    }
    const call = getCallInfo(node);
    if (call?.calleePath !== undefined && /^(typeof|Array\.isArray|Object\.hasOwn|Object\.prototype\.hasOwnProperty\.call)$/.test(call.calleePath)) {
      found = true;
      return;
    }
    if (call?.calleeName === 'hasOwnProperty') {
      found = true;
    }
    if (node.kind === SyntaxKind.BinaryExpression) {
      const bin = node as Node & { operatorToken: Node };
      if (bin.operatorToken.kind === SyntaxKind.InstanceOfKeyword) found = true;
    }
  });
  return found;
}

function hasPrivilegedAction(body: Node): boolean {
  const privileged = new Set([
    'chrome.tabs.executeScript',
    'chrome.scripting.executeScript',
    'browser.tabs.executeScript',
    'browser.scripting.executeScript',
    'chrome.tabs.remove',
    'chrome.tabs.update',
    'chrome.cookies.getAll',
    'chrome.cookies.remove',
    'chrome.history.deleteAll',
    'chrome.downloads.download',
    'chrome.management.setEnabled',
  ]);
  let found = false;
  walkAst(body, (node) => {
    if (found) return;
    const call = getCallInfo(node);
    if (call?.calleePath !== undefined && privileged.has(call.calleePath)) {
      found = true;
    }
  });
  return found;
}

function getListenerCallback(node: Node): Node | undefined {
  const call = getCallInfo(node);
  if (call === undefined) return undefined;
  const path = call.calleePath ?? '';
  if (!/\.addListener$/.test(path)) return undefined;
  if (!/(onMessage|onMessageExternal|onConnect|onConnectExternal)/.test(path)) return undefined;
  const first = call.arguments[0];
  const unwrapped = unwrapExpression(first);
  return unwrapped !== undefined && isFunctionLike(unwrapped) ? unwrapped : undefined;
}

export const noUnvalidatedMessageSenderRule: AuditRule = {
  meta: {
    id: 'no-unvalidated-message-sender',
    category: 'browser-extension',
    defaultSeverity: 'warning',
    description: 'Warn when message listeners do not validate sender identity.',
    rationale: 'Unvalidated sender allows untrusted pages/extensions to trigger privileged actions.',
    recommendation: 'Validate sender.id/url/origin before acting on messages.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const callback = getListenerCallback(node);
      if (callback === undefined) return;
      const body = functionBody(callback);
      if (body === undefined) return;
      if (containsSenderValidation(body)) return;
      context.report({
        message: 'Message listener does not validate sender identity (sender.id/url/origin).',
        node: callback,
        ...getNodeLocation(context.file, callback),
        confidence: 'medium',
        recommendation: 'Check sender.id or sender.url/origin before handling the message.',
      });
    });
  },
};

export const noUnvalidatedMessagePayloadRule: AuditRule = {
  meta: {
    id: 'no-unvalidated-message-payload',
    category: 'browser-extension',
    defaultSeverity: 'warning',
    description: 'Warn when message listeners do not validate message payload shape/type.',
    rationale: 'Unvalidated payloads can trigger unexpected privileged behavior.',
    recommendation: 'Validate message type/shape before using message fields.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const callback = getListenerCallback(node);
      if (callback === undefined) return;
      const body = functionBody(callback);
      if (body === undefined) return;
      if (containsPayloadValidation(body)) return;
      context.report({
        message: 'Message listener does not validate message payload shape or type.',
        node: callback,
        ...getNodeLocation(context.file, callback),
        confidence: 'low',
        recommendation: 'Check message type/fields (typeof/shape checks) before acting.',
      });
    });
  },
};

export const noPrivilegedMessageHandlerRule: AuditRule = {
  meta: {
    id: 'no-privileged-message-handler',
    category: 'browser-extension',
    defaultSeverity: 'error',
    description: 'Error when privileged extension actions run in a message handler without sender validation.',
    rationale: 'Privileged actions behind unvalidated messages are a common extension compromise vector.',
    recommendation: 'Validate sender identity and payload before executing privileged browser APIs.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const callback = getListenerCallback(node);
      if (callback === undefined) return;
      const body = functionBody(callback);
      if (body === undefined) return;
      if (!hasPrivilegedAction(body) || containsSenderValidation(body)) return;
      context.report({
        message: 'Privileged extension action is reachable from a message handler without sender validation.',
        node: callback,
        ...getNodeLocation(context.file, callback),
        confidence: 'high',
        recommendation: 'Require a trusted sender.id/url check before privileged actions.',
      });
    });
  },
};

export const noUnsafeMainWorldInjectionRule: AuditRule = {
  meta: {
    id: 'no-unsafe-main-world-injection',
    category: 'browser-extension',
    defaultSeverity: 'warning',
    description: 'Warn when scripts are injected into MAIN world.',
    rationale: 'MAIN-world injection exposes extension behavior to page-controlled code.',
    recommendation: 'Use isolated world unless MAIN is required; never inject untrusted code.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.PropertyAssignment) return;
      const prop = node as Node & { name: Node; initializer: Node };
      const name = getStaticMemberPath(prop.name) ?? (prop.name as Node & { text?: string }).text;
      if (name !== 'world') return;
      const value = unwrapExpression(prop.initializer) as Node & { text?: string } | undefined;
      if (value?.kind !== SyntaxKind.StringLiteral || value.text !== 'MAIN') return;
      context.report({
        message: 'Script injection targets MAIN world; this breaks extension isolation.',
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'high',
        recommendation: 'Use world: "ISOLATED" unless there is a strict, reviewed need for MAIN.',
      });
    });
  },
};

export const messagingRules: readonly AuditRule[] = [
  noUnvalidatedMessageSenderRule,
  noUnvalidatedMessagePayloadRule,
  noPrivilegedMessageHandlerRule,
  noUnsafeMainWorldInjectionRule,
];
