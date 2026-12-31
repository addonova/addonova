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

function isLoopKind(kind: number): boolean {
  return (
    kind === SyntaxKind.ForStatement ||
    kind === SyntaxKind.ForInStatement ||
    kind === SyntaxKind.ForOfStatement ||
    kind === SyntaxKind.WhileStatement ||
    kind === SyntaxKind.DoStatement
  );
}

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
    const rel = context.file.relativePath.replace(/\\/g, '/');
    const isPersistentContext = /(^|\/)(background|service[-_]?worker|sw|offscreen)(\.[^/]+)?(\/[^/]+)?\.[cm]?[jt]sx?$/.test(rel);

    let adds = 0;
    let removes = 0;
    let leakProneAdds = 0;

    const visit = (node: Node, inLoop: boolean): void => {
      const name = getCallInfo(node)?.calleeName;
      if (name === 'addEventListener' || name === 'addListener') {
        adds += 1;
        if (name === 'addEventListener' || !isPersistentContext || inLoop) {
          leakProneAdds += 1;
        }
      }
      if (name === 'removeEventListener' || name === 'removeListener') removes += 1;

      const nextLoop = inLoop || isLoopKind(node.kind);
      node.forEachChild((child) => {
        visit(child, nextLoop);
        return undefined;
      });
    };

    visit(context.file.sourceFile as unknown as Node, false);

    if (adds > 0 && removes === 0 && leakProneAdds > 0) {
      context.report({
        message: 'Listener added but no listener removal found in this file.',
        line: 1,
        column: 1,
        confidence: 'low',
        recommendation: 'Remove listeners during cleanup to avoid leaks/duplicate handling.',
      });
    }
  },
};

const TIMER_SCHEDULE_NAMES = new Set(['setTimeout', 'setInterval']);
const TIMER_CLEAR_NAMES = new Set(['clearTimeout', 'clearInterval']);
const TIMER_MODULES = new Set(['timers', 'node:timers']);
const GLOBAL_TIMER_CALLEES = new Map<string, 'schedule' | 'clear'>([
  ['setTimeout', 'schedule'],
  ['setInterval', 'schedule'],
  ['window.setTimeout', 'schedule'],
  ['window.setInterval', 'schedule'],
  ['globalThis.setTimeout', 'schedule'],
  ['globalThis.setInterval', 'schedule'],
  ['self.setTimeout', 'schedule'],
  ['self.setInterval', 'schedule'],
  ['clearTimeout', 'clear'],
  ['clearInterval', 'clear'],
  ['window.clearTimeout', 'clear'],
  ['window.clearInterval', 'clear'],
  ['globalThis.clearTimeout', 'clear'],
  ['globalThis.clearInterval', 'clear'],
  ['self.clearTimeout', 'clear'],
  ['self.clearInterval', 'clear'],
]);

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
    const root = context.file.sourceFile as unknown as Node;
    const timerBindings = new Map<string, 'schedule' | 'clear'>();
    const timerNamespaces = new Set<string>();

    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.ImportDeclaration) return;
      const decl = node as Node & {
        importClause?: Node & { namedBindings?: Node };
        moduleSpecifier?: Node;
      };
      const moduleName = getIdentifierName(decl.moduleSpecifier);
      if (moduleName === undefined || !TIMER_MODULES.has(moduleName)) return;

      const named = decl.importClause?.namedBindings;
      if (named?.kind === SyntaxKind.NamespaceImport) {
        const local = getIdentifierName((named as Node & { name: Node }).name);
        if (local !== undefined) timerNamespaces.add(local);
      } else if (named?.kind === SyntaxKind.NamedImports) {
        const elements = (named as Node & { elements: readonly Node[] }).elements;
        for (const element of elements) {
          const spec = element as Node & { name: Node; propertyName?: Node };
          const imported = getIdentifierName(spec.propertyName ?? spec.name);
          const local = getIdentifierName(spec.name);
          if (local === undefined || imported === undefined) continue;
          if (TIMER_SCHEDULE_NAMES.has(imported)) timerBindings.set(local, 'schedule');
          else if (TIMER_CLEAR_NAMES.has(imported)) timerBindings.set(local, 'clear');
        }
      }
    });

    const kindOfCallee = (path: string | undefined): 'schedule' | 'clear' | undefined => {
      if (path === undefined) return undefined;
      const binding = timerBindings.get(path);
      if (binding !== undefined) return binding;
      const dot = path.indexOf('.');
      if (dot !== -1 && timerNamespaces.has(path.slice(0, dot))) {
        const member = path.slice(dot + 1);
        if (TIMER_SCHEDULE_NAMES.has(member)) return 'schedule';
        if (TIMER_CLEAR_NAMES.has(member)) return 'clear';
      }
      return GLOBAL_TIMER_CALLEES.get(path);
    };

    const promiseDelayTimers = new Set<Node>();
    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.NewExpression) return;
      const promiseCall = getCallInfo(node);
      if (promiseCall?.calleeName !== 'Promise') return;
      const executor = unwrapExpression(promiseCall.arguments[0]);
      if (executor?.kind !== SyntaxKind.ArrowFunction && executor?.kind !== SyntaxKind.FunctionExpression) return;
      const parameters = (executor as Node & { parameters?: readonly Node[] }).parameters ?? [];
      const resolveNames = new Set<string>();
      for (const parameter of parameters) {
        const name = getIdentifierName((parameter as Node & { name?: Node }).name);
        if (name !== undefined) resolveNames.add(name);
      }
      if (resolveNames.size === 0) return;

      walkAst(executor, (child) => {
        if (child.kind !== SyntaxKind.CallExpression) return;
        const call = getCallInfo(child);
        if (call === undefined || call.calleeName !== 'setTimeout') return;
        if (kindOfCallee(call.calleePath) !== 'schedule') return;
        const first = unwrapExpression(call.arguments[0]);
        if (first === undefined) return;
        const direct = getIdentifierName(first);
        if (direct !== undefined && resolveNames.has(direct)) {
          promiseDelayTimers.add(child);
          return;
        }
        if (first.kind === SyntaxKind.ArrowFunction || first.kind === SyntaxKind.FunctionExpression) {
          let callsResolve = false;
          walkAst(first, (inner) => {
            const innerName = getCallInfo(inner)?.calleeName;
            if (innerName !== undefined && resolveNames.has(innerName)) callsResolve = true;
          });
          if (callsResolve) promiseDelayTimers.add(child);
        }
      });
    });

    let timers = 0; let clears = 0;
    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.CallExpression) return;
      const kind = kindOfCallee(getCallInfo(node)?.calleePath);
      if (kind === 'schedule' && !promiseDelayTimers.has(node)) timers += 1;
      else if (kind === 'clear') clears += 1;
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
