import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { getCallInfo, getNodeLocation, walkAst } from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

function isLoop(node: Node): boolean {
  return [SyntaxKind.ForStatement, SyntaxKind.ForOfStatement, SyntaxKind.ForInStatement, SyntaxKind.WhileStatement, SyntaxKind.DoStatement].includes(node.kind);
}

export const noSyncWorkInEventHandlerRule: AuditRule = {
  meta: {
    id: 'no-sync-work-in-event-handler',
    category: 'performance',
    defaultSeverity: 'info',
    description: 'Heuristic: warn on expensive sync work directly in event listeners.',
    rationale: 'Heavy sync work in handlers can block extension UI/content scripts.',
    recommendation: 'Defer heavy work (requestIdleCallback/setTimeout/worker) or chunk processing.',
  },
  check(context) {
    const expensive = new Set(['JSON.parse', 'JSON.stringify', 'localStorage.getItem', 'localStorage.setItem']);
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      const call = getCallInfo(node);
      if (call?.calleeName !== 'addEventListener') return;
      const handler = call.arguments[1];
      if (handler === undefined) return;
      if (handler.kind !== SyntaxKind.FunctionExpression && handler.kind !== SyntaxKind.ArrowFunction) return;
      let hit: Node | undefined;
      walkAst(handler, (inner) => {
        if (hit) return;
        const c = getCallInfo(inner);
        const p = c?.calleePath;
        if (p && expensive.has(p)) hit = inner;
      });
      if (hit) {
        context.report({ message: 'Potentially expensive synchronous work inside event handler.', node: hit, ...getNodeLocation(context.file, hit), confidence: 'low', recommendation: 'Move expensive work off the handler hot path when possible.' });
      }
    });
  },
};

export const noExpensiveWorkInLoopRule: AuditRule = {
  meta: {
    id: 'no-expensive-work-in-loop',
    category: 'performance',
    defaultSeverity: 'info',
    description: 'Heuristic: warn on expensive work inside loops.',
    rationale: 'Repeated expensive operations in loops can degrade extension responsiveness.',
    recommendation: 'Hoist invariant work out of the loop or batch operations.',
  },
  check(context) {
    const expensive = new Set(['JSON.parse', 'JSON.stringify', 'document.querySelector', 'document.querySelectorAll']);
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      if (!isLoop(node)) return;
      walkAst(node, (inner) => {
        if (inner === node) return;
        const c = getCallInfo(inner);
        const p = c?.calleePath;
        if (p && expensive.has(p)) {
          context.report({ message: `Potentially expensive "${p}" inside a loop.`, node: inner, ...getNodeLocation(context.file, inner), confidence: 'low', recommendation: 'Hoist or batch expensive work outside the loop when possible.' });
        }
      });
    });
  },
};

export const performanceRules: readonly AuditRule[] = [
  noSyncWorkInEventHandlerRule,
  noExpensiveWorkInLoopRule,
];
