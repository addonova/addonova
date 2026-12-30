import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { lineAndColumn } from './parser.ts';
import type { ParsedAuditFile, ParsedSourceFile } from './parser.ts';
import type { AuditRelatedLocation } from '../types.ts';

export function walkAst(root: Node, visit: (node: Node) => void): void {
  visit(root);
  root.forEachChild((child) => {
    walkAst(child, visit);
    return undefined;
  });
}

export function isKind(node: Node | undefined, kind: number): boolean {
  return node?.kind === kind;
}

export function getIdentifierName(node: Node | undefined): string | undefined {
  if (node === undefined) {
    return undefined;
  }

  if (node.kind === SyntaxKind.Identifier) {
    return (node as Node & { text?: string }).text;
  }

  if (
    node.kind === SyntaxKind.StringLiteral ||
    node.kind === SyntaxKind.NoSubstitutionTemplateLiteral
  ) {
    return (node as Node & { text?: string }).text;
  }

  return undefined;
}

export function getStringValue(node: Node | undefined): string | undefined {
  if (node === undefined) {
    return undefined;
  }

  if (
    node.kind === SyntaxKind.StringLiteral ||
    node.kind === SyntaxKind.NoSubstitutionTemplateLiteral
  ) {
    return (node as Node & { text?: string }).text;
  }

  if (node.kind === SyntaxKind.Identifier) {
    return (node as Node & { text?: string }).text;
  }

  if (node.kind === SyntaxKind.TemplateExpression) {
    const head = (node as Node & { head?: Node }).head;
    return getStringValue(head);
  }

  return undefined;
}

export function getStaticMemberPath(node: Node | undefined): string | undefined {
  if (node === undefined) {
    return undefined;
  }

  if (node.kind === SyntaxKind.Identifier) {
    return getIdentifierName(node);
  }

  if (node.kind === SyntaxKind.PropertyAccessExpression) {
    const access = node as Node & { expression: Node; name: Node };
    const left = getStaticMemberPath(access.expression);
    const right = getIdentifierName(access.name);
    return left === undefined || right === undefined
      ? undefined
      : `${left}.${right}`;
  }

  if (node.kind === SyntaxKind.ElementAccessExpression) {
    const access = node as Node & { expression: Node; argumentExpression: Node };
    const left = getStaticMemberPath(access.expression);
    const key = getStringValue(access.argumentExpression);
    return left === undefined || key === undefined
      ? undefined
      : `${left}.${key}`;
  }

  if (node.kind === SyntaxKind.ParenthesizedExpression) {
    return getStaticMemberPath((node as Node & { expression: Node }).expression);
  }

  if (node.kind === SyntaxKind.AsExpression || node.kind === SyntaxKind.NonNullExpression) {
    return getStaticMemberPath((node as Node & { expression: Node }).expression);
  }

  return undefined;
}

export interface CallInfo {
  readonly calleePath: string | undefined;
  readonly calleeName: string | undefined;
  readonly arguments: readonly Node[];
  readonly isNew: boolean;
}

export function getCallInfo(node: Node | undefined): CallInfo | undefined {
  if (
    node === undefined ||
    (node.kind !== SyntaxKind.CallExpression &&
      node.kind !== SyntaxKind.NewExpression)
  ) {
    return undefined;
  }

  const call = node as Node & {
    expression: Node;
    arguments?: readonly Node[];
  };

  const calleePath = getStaticMemberPath(call.expression);
  const lastSegment = calleePath?.split('.').at(-1);

  return {
    calleePath,
    calleeName: lastSegment,
    arguments: call.arguments ?? [],
    isNew: node.kind === SyntaxKind.NewExpression,
  };
}

export function getNodeLocation(
  file: AuditSourceFileLike,
  node: Node,
): { line: number; column: number; endLine: number; endColumn: number } {
  const start = lineAndColumn(file.sourceFile, node.getStart());
  const end = lineAndColumn(file.sourceFile, node.end);
  return {
    line: start.line,
    column: start.column,
    endLine: end.line,
    endColumn: end.column,
  };
}

export interface AuditSourceFileLike {
  readonly filePath: string;
  readonly sourceFile: ParsedSourceFile;
}

export function relatedLocation(
  file: AuditSourceFileLike,
  node: Node,
  message: string,
): AuditRelatedLocation {
  const start = lineAndColumn(file.sourceFile, node.getStart());
  return {
    filePath: file.filePath,
    line: start.line,
    column: start.column,
    message,
  };
}

export function getEnclosingFunction(node: Node): Node | undefined {
  let current: Node | undefined = node.parent;

  while (current !== undefined) {
    if (
      current.kind === SyntaxKind.FunctionDeclaration ||
      current.kind === SyntaxKind.FunctionExpression ||
      current.kind === SyntaxKind.ArrowFunction ||
      current.kind === SyntaxKind.MethodDeclaration
    ) {
      return current;
    }

    current = current.parent;
  }

  return undefined;
}

export function isFunctionLike(node: Node | undefined): boolean {
  if (node === undefined) {
    return false;
  }

  return (
    node.kind === SyntaxKind.FunctionDeclaration ||
    node.kind === SyntaxKind.FunctionExpression ||
    node.kind === SyntaxKind.ArrowFunction ||
    node.kind === SyntaxKind.MethodDeclaration
  );
}

export function getFunctionParameters(node: Node): readonly Node[] {
  if (!isFunctionLike(node)) {
    return [];
  }

  const parameters = (node as Node & { parameters?: readonly Node[] }).parameters;
  return parameters ?? [];
}

export function getBinaryInfo(node: Node | undefined): {
  operator: number;
  left: Node;
  right: Node;
} | undefined {
  if (node?.kind !== SyntaxKind.BinaryExpression) {
    return undefined;
  }

  const binary = node as Node & {
    operatorToken: Node;
    left: Node;
    right: Node;
  };

  return {
    operator: binary.operatorToken.kind,
    left: binary.left,
    right: binary.right,
  };
}

export function unwrapExpression(node: Node | undefined): Node | undefined {
  let current = node;

  while (
    current !== undefined &&
    (current.kind === SyntaxKind.ParenthesizedExpression ||
      current.kind === SyntaxKind.AsExpression ||
      current.kind === SyntaxKind.NonNullExpression ||
      current.kind === SyntaxKind.TypeAssertionExpression)
  ) {
    current = (current as Node & { expression: Node }).expression;
  }

  return current;
}

function skipQuoted(text: string, start: number, quote: string): number {
  let index = start + 1;

  while (index < text.length) {
    const ch = text[index];

    if (ch === '\\') {
      index += 2;
      continue;
    }

    if (ch === quote) {
      return index + 1;
    }

    index += 1;
  }

  return index;
}

const REGEX_PRECEDING_WORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'of',
  'new',
  'yield',
  'await',
  'else',
  'do',
]);

function startsRegex(text: string, index: number): boolean {
  let cursor = index - 1;
  while (cursor >= 0 && /\s/.test(text[cursor] ?? '')) {
    cursor -= 1;
  }
  if (cursor < 0) {
    return true;
  }
  const before = text[cursor] ?? '';
  if ('([{,;=:!?&|+-*%^~<>'.includes(before)) {
    return true;
  }
  const word = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, cursor + 1));
  return word !== null && REGEX_PRECEDING_WORDS.has(word[0]);
}

function skipRegex(text: string, start: number): number {
  let index = start + 1;
  let inClass = false;

  while (index < text.length) {
    const ch = text[index];
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      return start + 1;
    }
    if (ch === '[') {
      inClass = true;
    } else if (ch === ']') {
      inClass = false;
    } else if (ch === '/' && !inClass) {
      index += 1;
      break;
    }
    index += 1;
  }

  while (index < text.length && /[A-Za-z]/.test(text[index] ?? '')) {
    index += 1;
  }

  return index;
}

export function getComments(file: ParsedAuditFile): readonly {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
}[] {
  const comments: { text: string; start: number; end: number; line: number }[] = [];
  const text = file.text;
  let index = 0;

  while (index < text.length) {
    const ch = text[index];
    const next = text[index + 1];

    if (ch === '/' && next === '/') {
      const start = index;
      index += 2;
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') {
        index += 1;
      }
      comments.push({
        text: text.slice(start, index),
        start,
        end: index,
        line: lineAndColumn(file.sourceFile, start).line,
      });
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = index;
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        index += 1;
      }
      index = Math.min(index + 2, text.length);
      comments.push({
        text: text.slice(start, index),
        start,
        end: index,
        line: lineAndColumn(file.sourceFile, start).line,
      });
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      index = skipQuoted(text, index, ch);
      continue;
    }

    if (ch === '/' && startsRegex(text, index)) {
      index = skipRegex(text, index);
      continue;
    }

    index += 1;
  }

  return comments;
}
