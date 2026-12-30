import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import {
  getCallInfo,
  getIdentifierName,
  getNodeLocation,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditRule } from '../../types.ts';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countIdentifier(text: string, name: string): number {
  const re = new RegExp('\\b' + escapeRegExp(name) + '\\b', 'g');
  let count = 0;
  while (re.exec(text) !== null) {
    count += 1;
    if (count > 1) {
      return count;
    }
  }
  return count;
}

function isExportedVariableDeclaration(node: Node): boolean {
  const declarationList = node.parent;
  if (declarationList?.kind !== SyntaxKind.VariableDeclarationList) {
    return false;
  }
  const statement = declarationList.parent;
  if (statement?.kind !== SyntaxKind.VariableStatement) {
    return false;
  }
  const modifiers = (statement as Node & { modifiers?: readonly Node[] }).modifiers ?? [];
  return modifiers.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword);
}

function isTypeOnlyImport(node: Node): boolean {
  const clause = (node as Node & { importClause?: Node & { isTypeOnly?: boolean } }).importClause;
  return clause?.isTypeOnly === true;
}

export const noUnusedImportRule: AuditRule = {
  meta: {
    id: 'no-unused-import',
    category: 'quality',
    defaultSeverity: 'warning',
    description: 'Warn on unused imports (heuristic).',
    rationale: 'Unused imports add noise and can hide dead code.',
    recommendation: 'Remove unused imports.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    const text = context.file.text;
    const imports: { name: string; node: Node }[] = [];
    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.ImportDeclaration) return;
      if (isTypeOnlyImport(node)) return;
      const clause = (node as Node & { importClause?: Node }).importClause as
        | (Node & { name?: Node; namedBindings?: Node; isTypeOnly?: boolean })
        | undefined;
      if (clause?.name) {
        const n = getIdentifierName(clause.name);
        if (n) imports.push({ name: n, node: clause.name });
      }
      const bindings = clause?.namedBindings as
        | (Node & { elements?: readonly Node[]; name?: Node })
        | undefined;
      if (bindings?.elements) {
        for (const el of bindings.elements) {
          const element = el as Node & { name: Node; isTypeOnly?: boolean };
          if (element.isTypeOnly === true) continue;
          const n = getIdentifierName(element.name);
          if (n) imports.push({ name: n, node: element.name });
        }
      }
      if (bindings && bindings.kind === SyntaxKind.NamespaceImport) {
        const n = getIdentifierName((bindings as Node & { name: Node }).name);
        if (n) imports.push({ name: n, node: bindings });
      }
    });
    for (const imp of imports) {
      if (countIdentifier(text, imp.name) <= 1) {
        context.report({
          message: `Imported "${imp.name}" is never used.`,
          node: imp.node,
          ...getNodeLocation(context.file, imp.node),
          confidence: 'low',
        });
      }
    }
  },
};

export const noUnusedVariableRule: AuditRule = {
  meta: {
    id: 'no-unused-variable',
    category: 'quality',
    defaultSeverity: 'warning',
    description: 'Warn on unused local variables (heuristic).',
    rationale: 'Unused variables indicate dead code or incomplete refactors.',
    recommendation: 'Remove the variable or use it.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    const text = context.file.text;
    const vars: { name: string; node: Node }[] = [];
    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.VariableDeclaration) return;
      if (isExportedVariableDeclaration(node)) return;
      const decl = node as Node & { name: Node };
      if (decl.name.kind !== SyntaxKind.Identifier) return;
      const name = getIdentifierName(decl.name);
      if (!name || name.startsWith('_')) return;
      vars.push({ name, node: decl.name });
    });
    for (const v of vars) {
      if (countIdentifier(text, v.name) <= 1) {
        context.report({
          message: `Variable "${v.name}" is declared but never used.`,
          node: v.node,
          ...getNodeLocation(context.file, v.node),
          confidence: 'low',
        });
      }
    }
  },
};

export const noDebugConsoleRule: AuditRule = {
  meta: {
    id: 'no-debug-console',
    category: 'quality',
    defaultSeverity: 'off',
    description: 'Disallow debug console statements (off by default).',
    rationale: 'Debug console output can leak information and clutter extension logs.',
    recommendation: 'Remove console.debug/log statements or gate them behind a debug flag.',
    fixable: true,
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath !== 'console.debug' && call?.calleePath !== 'console.log') return;
      const statement = node.parent?.kind === SyntaxKind.ExpressionStatement ? node.parent : undefined;
      context.report({
        message: `Avoid ${call.calleePath}() in production extension code.`,
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'medium',
        ...(statement === undefined
          ? {}
          : {
              fix: {
                description: `Remove ${call.calleePath}() statement.`,
                edits: [
                  {
                    start: statement.getStart(),
                    end: statement.end,
                    text: '',
                  },
                ],
              },
            }),
      });
    });
  },
};

export const noDeprecatedApiRule: AuditRule = {
  meta: {
    id: 'no-deprecated-api',
    category: 'quality',
    defaultSeverity: 'info',
    description: 'Warn on deprecated browser/DOM APIs commonly used in extensions.',
    rationale: 'Deprecated APIs may be removed or behave inconsistently across browsers.',
    recommendation: 'Migrate to the modern replacement API.',
  },
  check(context) {
    const deprecated = new Map<string, string>([
      ['document.execCommand', 'Use Clipboard API (navigator.clipboard) or supported alternatives.'],
      ['chrome.extension.getURL', 'Use chrome.runtime.getURL().'],
      ['chrome.extension.getBackgroundPage', 'Use chrome.runtime messaging or service worker APIs.'],
      ['browser.extension.getURL', 'Use browser.runtime.getURL().'],
      ['window.external.AddSearchProvider', 'This API is obsolete.'],
    ]);
    walkAst(context.file.sourceFile as unknown as Node, (node) => {
      const call = getCallInfo(node);
      const path = call?.calleePath;
      if (path === undefined) return;
      const rec = deprecated.get(path);
      if (rec === undefined) return;
      context.report({
        message: `Deprecated API "${path}" used.`,
        node,
        ...getNodeLocation(context.file, node),
        confidence: 'high',
        recommendation: rec,
      });
    });
  },
};

export const qualityRules: readonly AuditRule[] = [
  noUnusedImportRule,
  noUnusedVariableRule,
  noDebugConsoleRule,
  noDeprecatedApiRule,
];
