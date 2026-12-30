import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getIdentifierName,
  getNodeLocation,
  unwrapExpression,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

export const noEmptyCatchRule: AuditRule = {
  meta: {
    id: 'no-empty-catch',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Disallow empty catch blocks.',
    rationale: 'Swallowing errors hides failures and makes extension bugs hard to diagnose.',
    recommendation: 'Handle the error, log with context, or rethrow after cleanup.',
  },
  check(context) {
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      if (node.kind !== SyntaxKind.CatchClause) return;
      const clause = node as Node & { block?: Node };
      const block = clause.block;
      if (block?.kind !== SyntaxKind.Block) return;
      const statements = (block as Node & { statements?: readonly Node[] }).statements ?? [];
      if (statements.length === 0) {
        context.report({ message: 'Empty catch block swallows errors.', node, ...getNodeLocation(context.file, node), confidence: 'high' });
      }
    });
  },
};

export const noUnhandledPromiseRule: AuditRule = {
  meta: {
    id: 'no-unhandled-promise',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Warn on obvious unhandled promise-returning calls.',
    rationale: 'Unhandled promise rejections can break async extension flows silently.',
    recommendation: 'Await the promise, return it, or attach .catch().',
  },
  check(context) {
    const promiseCalls = new Set([
      'fetch',
      'chrome.runtime.sendMessage',
      'chrome.tabs.sendMessage',
      'chrome.tabs.query',
      'chrome.tabs.update',
      'chrome.tabs.remove',
      'chrome.tabs.create',
      'chrome.storage.local.get',
      'chrome.storage.local.set',
      'chrome.storage.local.remove',
      'chrome.storage.sync.get',
      'chrome.storage.sync.set',
      'chrome.storage.sync.remove',
      'chrome.scripting.executeScript',
      'chrome.permissions.request',
      'chrome.permissions.contains',
      'browser.runtime.sendMessage',
      'browser.tabs.sendMessage',
      'browser.tabs.query',
      'browser.storage.local.get',
      'browser.storage.local.set',
      'browser.storage.sync.get',
      'browser.storage.sync.set',
    ]);
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      if (node.kind !== SyntaxKind.ExpressionStatement) return;
      const expr = (node as Node & { expression: Node }).expression;
      if (expr.kind === SyntaxKind.AwaitExpression || expr.kind === SyntaxKind.VoidExpression) return;
      const call = getCallInfo(expr);
      if (call === undefined) return;
      const path = call.calleePath ?? '';
      const looksPromise = promiseCalls.has(path) || (path.startsWith('chrome.') && /\.(sendMessage|query|get|set|remove|executeScript|openPopup)$/.test(path)) || (path.startsWith('browser.') && /\.(sendMessage|query|get|set|remove|executeScript)$/.test(path));
      if (!looksPromise) return;
      if (path.endsWith('.catch') || path.endsWith('.then')) return;
      context.report({ message: `Promise-returning call "${path}" is not awaited or handled.`, node, ...getNodeLocation(context.file, node), confidence: 'low', recommendation: 'Use await, return it, or explicitly handle rejection.' });
    });
  },
};

export const noUnreachableCodeRule: AuditRule = {
  meta: {
    id: 'no-unreachable-code',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Disallow statements after return/throw/break/continue.',
    rationale: 'Unreachable code indicates logic mistakes.',
    recommendation: 'Remove unreachable statements or fix control flow.',
  },
  check(context) {
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      if (node.kind !== SyntaxKind.Block && node.kind !== SyntaxKind.CaseClause && node.kind !== SyntaxKind.DefaultClause) return;
      const statements = (node as Node & { statements?: readonly Node[] }).statements ?? [];
      let terminated = false;
      for (const stmt of statements) {
        if (terminated) {
          context.report({ message: 'Unreachable code detected.', node: stmt, ...getNodeLocation(context.file, stmt), confidence: 'high' });
          break;
        }
        if ([SyntaxKind.ReturnStatement, SyntaxKind.ThrowStatement, SyntaxKind.BreakStatement, SyntaxKind.ContinueStatement].includes(stmt.kind)) {
          terminated = true;
        }
      }
    });
  },
};

export const noConstantConditionRule: AuditRule = {
  meta: {
    id: 'no-constant-condition',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Disallow constant conditions in if/while/for/conditional expressions.',
    rationale: 'Constant conditions usually indicate dead branches or placeholder logic.',
    recommendation: 'Use a real condition or remove the dead branch.',
  },
  check(context) {
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      let test: Node | undefined;
      if (node.kind === SyntaxKind.IfStatement || node.kind === SyntaxKind.WhileStatement || node.kind === SyntaxKind.DoStatement) {
        test = (node as Node & { expression: Node }).expression;
      } else if (node.kind === SyntaxKind.ConditionalExpression) {
        test = (node as Node & { condition: Node }).condition;
      } else if (node.kind === SyntaxKind.ForStatement) {
        test = (node as Node & { condition?: Node }).condition;
      }
      if (test === undefined) return;
      const expr = unwrapExpression(test);
      if (expr === undefined) return;
      const constant = expr.kind === SyntaxKind.TrueKeyword || expr.kind === SyntaxKind.FalseKeyword || expr.kind === SyntaxKind.NullKeyword || expr.kind === SyntaxKind.NumericLiteral || expr.kind === SyntaxKind.StringLiteral;
      if (!constant) return;
      context.report({ message: 'Constant condition detected.', node: test, ...getNodeLocation(context.file, test), confidence: 'high' });
    });
  },
};

export const noDuplicateDeclarationRule: AuditRule = {
  meta: {
    id: 'no-duplicate-declaration',
    category: 'reliability',
    defaultSeverity: 'error',
    description: 'Disallow duplicate same-scope variable/function declarations.',
    rationale: 'Duplicate declarations cause confusing shadowing and logic bugs.',
    recommendation: 'Rename or remove the duplicate declaration.',
  },
  check(context) {
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      if (node.kind !== SyntaxKind.Block && node.kind !== SyntaxKind.SourceFile) return;
      const seen = new Set<string>();
      const statements = (node as Node & { statements?: readonly Node[] }).statements ?? [];
      for (const stmt of statements) {
        if (stmt.kind === SyntaxKind.FunctionDeclaration) {
          const name = getIdentifierName((stmt as Node & { name?: Node }).name);
          if (name) { if (seen.has(name)) context.report({ message: `Duplicate declaration "${name}".`, node: stmt, ...getNodeLocation(context.file, stmt), confidence: 'high' }); seen.add(name); }
        }
        if (stmt.kind === SyntaxKind.VariableStatement) {
          const list = (stmt as Node & { declarationList: Node & { declarations: readonly Node[] } }).declarationList;
          for (const decl of list.declarations) {
            const name = getIdentifierName((decl as Node & { name: Node }).name);
            if (name) { if (seen.has(name)) context.report({ message: `Duplicate declaration "${name}".`, node: decl, ...getNodeLocation(context.file, decl), confidence: 'medium' }); seen.add(name); }
          }
        }
      }
    });
  },
};

export const noMissingListenerCleanupRule: AuditRule = {
  meta: {
    id: 'no-missing-listener-cleanup',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Warn when addEventListener/addListener has no matching removal in same file.',
    rationale: 'Leaked listeners can cause duplicate handlers and memory leaks in extension pages.',
    recommendation: 'Store the handler reference and remove it on cleanup/unload.',
  },
  check(context) {
    let adds = 0; let removes = 0;
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      const call = getCallInfo(node);
      const name = call?.calleeName;
      if (name === 'addEventListener' || name === 'addListener') adds += 1;
      if (name === 'removeEventListener' || name === 'removeListener') removes += 1;
    });
    if (adds > 0 && removes === 0) {
      context.report({ message: 'Listener added but no listener removal found in this file.', line: 1, column: 1, confidence: 'low', recommendation: 'Remove listeners during cleanup to avoid leaks/duplicate handling.' });
    }
  },
};

export const noMissingTimerCleanupRule: AuditRule = {
  meta: {
    id: 'no-missing-timer-cleanup',
    category: 'reliability',
    defaultSeverity: 'warning',
    description: 'Warn when setInterval/setTimeout has no matching clear in same file.',
    rationale: 'Uncleared timers can leak work in long-lived extension contexts.',
    recommendation: 'Call clearInterval/clearTimeout during cleanup.',
  },
  check(context) {
    let timers = 0; let clears = 0;
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      const call = getCallInfo(node);
      const name = call?.calleeName;
      if (name === 'setInterval' || name === 'setTimeout') timers += 1;
      if (name === 'clearInterval' || name === 'clearTimeout') clears += 1;
    });
    if (timers > 0 && clears === 0) {
      context.report({ message: 'Timer scheduled but no clearInterval/clearTimeout found in this file.', line: 1, column: 1, confidence: 'low', recommendation: 'Clear timers on teardown to avoid leaks.' });
    }
  },
};

export const reliabilityRules: readonly AuditRule[] = [
  noEmptyCatchRule,
  noUnhandledPromiseRule,
  noUnreachableCodeRule,
  noConstantConditionRule,
  noDuplicateDeclarationRule,
  noMissingListenerCleanupRule,
  noMissingTimerCleanupRule,
];
