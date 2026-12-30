import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getNodeLocation,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

const EVAL_CALLEES = new Set(['eval', 'window.eval', 'globalThis.eval', 'self.eval']);
const FUNCTION_CALLEES = new Set(['Function', 'window.Function', 'globalThis.Function']);
const TIMER_CALLEES = new Set([
  'setTimeout',
  'setInterval',
  'window.setTimeout',
  'window.setInterval',
  'globalThis.setTimeout',
  'globalThis.setInterval',
]);

export const noEvalRule: AuditRule = {
  meta: {
    id: 'no-eval',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow direct use of eval().',
    rationale: 'eval() executes arbitrary code and is blocked by extension CSP.',
    recommendation: 'Parse untrusted data with JSON.parse() or use a safe expression parser.',
    documentationUrl: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/eval',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath !== undefined && EVAL_CALLEES.has(call.calleePath)) {
        context.report({
          message: `Avoid eval(): direct code execution is unsafe and blocked by MV3 CSP.`,
          node,
          ...getNodeLocation(context.file, node),
          confidence: 'high',
        });
      }
    });
  },
};

export const noNewFunctionRule: AuditRule = {
  meta: {
    id: 'no-new-function',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow dynamic constructor Function().',
    rationale: 'Function() compiles strings into executable code like eval().',
    recommendation: 'Replace dynamic code generation with explicit functions or a safe parser.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath !== undefined && FUNCTION_CALLEES.has(call.calleePath)) {
        context.report({
          message: 'Avoid the dynamic Function constructor; it executes arbitrary strings.',
          node,
          ...getNodeLocation(context.file, node),
          confidence: 'high',
        });
      }
    });
  },
};

export const noStringTimerRule: AuditRule = {
  meta: {
    id: 'no-string-timer',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow string callbacks passed to setTimeout()/setInterval().',
    rationale: 'String timer callbacks are evaluated as code.',
    recommendation: 'Pass a function reference or arrow function instead of a string.',
    fixable: true,
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath === undefined || !TIMER_CALLEES.has(call.calleePath)) {
        return;
      }

      const first = call.arguments[0];
      if (first === undefined) {
        return;
      }

      if (
        first.kind === SyntaxKind.StringLiteral ||
        first.kind === SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        const textValue = (first as Node & { text?: string }).text ?? '';
        const safeBody = textValue.trim().length === 0 ? '' : textValue;
        context.report({
          message: 'Do not pass a string to setTimeout()/setInterval(); use a function callback.',
          node: first,
          ...getNodeLocation(context.file, first),
          confidence: 'high',
          fix: {
            description: 'Replace string timer callback with an arrow function.',
            edits: [
              {
                start: first.getStart(),
                end: first.end,
                text: `() => { ${safeBody} }`,
              },
            ],
          },
        });
        return;
      }

      if (first.kind === SyntaxKind.TemplateExpression || first.kind === SyntaxKind.BinaryExpression) {
        context.report({
          message: 'Do not pass a string to setTimeout()/setInterval(); use a function callback.',
          node: first,
          ...getNodeLocation(context.file, first),
          confidence: 'high',
        });
      }
    });
  },
};

export const dynamicExecutionRules: readonly AuditRule[] = [
  noEvalRule,
  noNewFunctionRule,
  noStringTimerRule,
];
