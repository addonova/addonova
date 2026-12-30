import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getBinaryInfo,
  getCallInfo,
  getEnclosingFunction,
  getIdentifierName,
  getStaticMemberPath,
  unwrapExpression,
  walkAst,
} from '../parser/ast-utils.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';

const UNTRUSTED_MEMBER_SOURCES = new Set([
  'location.search',
  'location.hash',
  'location.href',
  'location.pathname',
  'window.location.search',
  'window.location.hash',
  'window.location.href',
  'document.location.search',
  'document.location.hash',
  'document.cookie',
  'event.data',
  'msg.data',
  'message.data',
  'request.data',
  'payload.data',
  'e.data',
  'ev.data',
  'port.message',
]);

const UNTRUSTED_CALL_SOURCES = new Set([
  'prompt',
  'window.prompt',
  'URLSearchParams.get',
  'URLSearchParams.getAll',
  'localStorage.getItem',
  'sessionStorage.getItem',
  'fetch',
  'window.fetch',
  'response.json',
  'response.text',
  'res.json',
  'res.text',
]);

const SANITIZING_CALLS = new Set([
  'DOMPurify.sanitize',
  'sanitizeHtml',
  'sanitizeHTML',
  'escapeHtml',
  'escapeHTML',
  'encodeURIComponent',
  'encodeURI',
  'Number',
  'Boolean',
  'parseInt',
  'parseFloat',
]);

const SANITIZING_PROPERTIES = new Set([
  'textContent',
  'innerText',
]);

export interface TaintSource {
  readonly node: Node;
  readonly description: string;
}

export interface DataFlowAnalysis {
  isTainted(node: Node | undefined, depth?: number): boolean;
  findTaintSource(node: Node | undefined): TaintSource | undefined;
  isSanitizerCall(node: Node | undefined): boolean;
}

const analysisCache = new WeakMap<ParsedAuditFile, DataFlowAnalysis>();

export function analyzeDataFlow(file: ParsedAuditFile): DataFlowAnalysis {
  const cached = analysisCache.get(file);
  if (cached !== undefined) {
    return cached;
  }

  const assignments = new Map<string, { node: Node; expression: Node; scope: Node | undefined }[]>();
  const root = file.sourceFile as unknown as Node;

  walkAst(root, (node) => {
    if (node.kind === SyntaxKind.VariableDeclaration) {
      const decl = node as Node & { name: Node; initializer?: Node };
      const name = getIdentifierName(decl.name);
      if (name !== undefined && decl.initializer !== undefined) {
        const list = assignments.get(name) ?? [];
        list.push({
          node: decl.name,
          expression: decl.initializer,
          scope: getEnclosingFunction(decl.name),
        });
        assignments.set(name, list);
      }
    }

    if (node.kind === SyntaxKind.BinaryExpression) {
      const binary = getBinaryInfo(node);
      if (
        binary !== undefined &&
        binary.operator === SyntaxKind.EqualsToken &&
        binary.left.kind === SyntaxKind.Identifier
      ) {
        const name = getIdentifierName(binary.left);
        if (name !== undefined) {
          const list = assignments.get(name) ?? [];
          list.push({
            node: binary.left,
            expression: binary.right,
            scope: getEnclosingFunction(binary.left),
          });
          assignments.set(name, list);
        }
      }
    }
  });

  const findTaintSource = (
    node: Node | undefined,
    depth = 0,
    visited = new Set<Node>(),
  ): TaintSource | undefined => {
    if (node === undefined || depth > 8 || visited.has(node)) {
      return undefined;
    }
    visited.add(node);

    const expression = unwrapExpression(node);

    if (expression === undefined) {
      return undefined;
    }

    if (isSanitizerCall(expression)) {
      return undefined;
    }

    if (isLiteral(expression)) {
      return undefined;
    }

    if (expression.kind === SyntaxKind.Identifier) {
      const name = getIdentifierName(expression);
      if (name === undefined) {
        return undefined;
      }

      const scope = getEnclosingFunction(expression);
      const candidates = (assignments.get(name) ?? []).filter(
        (assignment) =>
          assignment.scope === scope &&
          assignment.node.getStart() < expression.getStart(),
      );

      for (const candidate of candidates.reverse()) {
        const source = findTaintSource(candidate.expression, depth + 1, visited);
        if (source !== undefined) {
          return source;
        }
      }

      return undefined;
    }

    const memberPath = getStaticMemberPath(expression);
    if (memberPath !== undefined && UNTRUSTED_MEMBER_SOURCES.has(memberPath)) {
      return { node: expression, description: memberPath };
    }

    if (memberPath !== undefined && SANITIZING_PROPERTIES.has(memberPath)) {
      return undefined;
    }

    if (
      expression.kind === SyntaxKind.PropertyAccessExpression ||
      expression.kind === SyntaxKind.ElementAccessExpression
    ) {
      const access = expression as Node & {
        expression: Node;
        name?: Node;
        argumentExpression?: Node;
      };
      const baseSource = findTaintSource(access.expression, depth + 1, visited);
      if (baseSource !== undefined) {
        return baseSource;
      }
      const key = access.name ?? access.argumentExpression;
      return findTaintSource(key, depth + 1, visited);
    }

    const call = getCallInfo(expression);
    if (call !== undefined) {
      if (call.calleePath !== undefined && UNTRUSTED_CALL_SOURCES.has(call.calleePath)) {
        return { node: expression, description: call.calleePath };
      }

      if (call.calleePath !== undefined && SANITIZING_CALLS.has(call.calleePath)) {
        return undefined;
      }

      for (const argument of call.arguments) {
        const source = findTaintSource(argument, depth + 1, visited);
        if (source !== undefined) {
          return source;
        }
      }

      return findTaintSource(call.calleePath === undefined ? undefined : expression, depth + 1, visited);
    }

    const binary = getBinaryInfo(expression);
    if (binary !== undefined) {
      return (
        findTaintSource(binary.left, depth + 1, visited) ??
        findTaintSource(binary.right, depth + 1, visited)
      );
    }

    if (expression.kind === SyntaxKind.TemplateExpression) {
      const template = expression as Node & {
        head: Node;
        templateSpans: readonly Node[];
      };
      for (const span of [template.head, ...template.templateSpans]) {
        const source = findTaintSource(span, depth + 1, visited);
        if (source !== undefined) {
          return source;
        }
      }
      return undefined;
    }

    if (expression.kind === SyntaxKind.TemplateSpan) {
      return findTaintSource(
        (expression as Node & { expression: Node }).expression,
        depth + 1,
        visited,
      );
    }

    if (expression.kind === SyntaxKind.ConditionalExpression) {
      const conditional = expression as Node & {
        condition: Node;
        whenTrue: Node;
        whenFalse: Node;
      };
      return (
        findTaintSource(conditional.condition, depth + 1, visited) ??
        findTaintSource(conditional.whenTrue, depth + 1, visited) ??
        findTaintSource(conditional.whenFalse, depth + 1, visited)
      );
    }

    return undefined;
  };

  const analysis: DataFlowAnalysis = {
    isTainted: (node) => findTaintSource(node) !== undefined,
    findTaintSource,
    isSanitizerCall,
  };

  analysisCache.set(file, analysis);
  return analysis;
}

function isSanitizerCall(node: Node | undefined): boolean {
  const call = getCallInfo(node ?? (undefined as unknown as Node));
  return (
    call !== undefined &&
    call.calleePath !== undefined &&
    SANITIZING_CALLS.has(call.calleePath)
  );
}

function isLiteral(node: Node): boolean {
  return (
    node.kind === SyntaxKind.StringLiteral ||
    node.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
    node.kind === SyntaxKind.NumericLiteral ||
    node.kind === SyntaxKind.BigIntLiteral ||
    node.kind === SyntaxKind.TrueKeyword ||
    node.kind === SyntaxKind.FalseKeyword ||
    node.kind === SyntaxKind.NullKeyword
  );
}
