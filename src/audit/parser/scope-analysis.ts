import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { getIdentifierName, walkAst } from './ast-utils.ts';
import type { ParsedAuditFile } from './parser.ts';

export type BindingKind =
  | 'import'
  | 'variable'
  | 'function'
  | 'parameter'
  | 'class'
  | 'catch';

export interface ScopeBinding {
  readonly name: string;
  readonly nameNode: Node;
  readonly kind: BindingKind;
  readonly moduleSpecifier?: string;
  readonly isTypeOnly: boolean;
  readonly scopeNode: Node;
}

export interface ScopeReference {
  readonly name: string;
  readonly node: Node;
  readonly scopeNode: Node;
}

export interface ScopeAnalysis {
  readonly bindings: readonly ScopeBinding[];
  readonly references: readonly ScopeReference[];
  isUsed(binding: ScopeBinding): boolean;
}

export function analyzeScope(file: ParsedAuditFile): ScopeAnalysis {
  const bindings: ScopeBinding[] = [];
  const references: ScopeReference[] = [];
  const declarationNameNodes = new Set<Node>();
  const propertyNameNodes = new Set<Node>();
  const root = file.sourceFile as unknown as Node;

  const addBinding = (nameNode: Node, kind: BindingKind, scopeNode: Node, moduleSpecifier?: string, isTypeOnly = false) => {
    const name = getIdentifierName(nameNode);
    if (name === undefined) {
      return;
    }
    declarationNameNodes.add(nameNode);
    bindings.push({
      name,
      nameNode,
      kind,
      scopeNode,
      ...(moduleSpecifier === undefined ? {} : { moduleSpecifier }),
      isTypeOnly,
    });
  };

  const collectBindingPattern = (pattern: Node, kind: BindingKind, scopeNode: Node) => {
    if (pattern.kind === SyntaxKind.Identifier) {
      addBinding(pattern, kind, scopeNode);
      return;
    }
    pattern.forEachChild((child) => {
      if (child.kind === SyntaxKind.Identifier) {
        addBinding(child, kind, scopeNode);
      } else if (
        child.kind === SyntaxKind.BindingElement ||
        child.kind === SyntaxKind.ObjectBindingPattern ||
        child.kind === SyntaxKind.ArrayBindingPattern ||
        child.kind === SyntaxKind.SpreadElement ||
        child.kind === SyntaxKind.ShorthandPropertyAssignment
      ) {
        collectBindingPattern(child, kind, scopeNode);
      }
      return undefined;
    });
  };

  const getScopeNode = (node: Node): Node => {
    let current: Node | undefined = node.parent;
    while (current !== undefined) {
      if (
        current.kind === SyntaxKind.Block ||
        current.kind === SyntaxKind.FunctionDeclaration ||
        current.kind === SyntaxKind.FunctionExpression ||
        current.kind === SyntaxKind.ArrowFunction ||
        current.kind === SyntaxKind.MethodDeclaration ||
        current.kind === SyntaxKind.SourceFile ||
        current.kind === SyntaxKind.FirstStatement
      ) {
        return current;
      }
      current = current.parent;
    }
    return root;
  };

  walkAst(root, (node) => {
    if (node.kind === SyntaxKind.PropertyAccessExpression) {
      const name = (node as Node & { name: Node }).name;
      propertyNameNodes.add(name);
    }

    if (node.kind === SyntaxKind.PropertyAssignment) {
      const name = (node as Node & { name: Node }).name;
      propertyNameNodes.add(name);
    }

    if (node.kind === SyntaxKind.ShorthandPropertyAssignment) {
      const name = (node as Node & { name: Node }).name;
      references.push({
        name: getIdentifierName(name) ?? '',
        node: name,
        scopeNode: getScopeNode(name),
      });
      declarationNameNodes.add(name);
    }

    if (node.kind === SyntaxKind.ImportDeclaration) {
      const importDecl = node as Node & {
        importClause?: Node & {
          name?: Node;
          namedBindings?: Node;
          isTypeOnly?: boolean;
        };
        moduleSpecifier?: Node;
      };
      const moduleSpecifier = getIdentifierName(importDecl.moduleSpecifier);
      const isTypeOnly = importDecl.importClause?.isTypeOnly === true;
      const scopeNode = getScopeNode(node);

      if (importDecl.importClause?.name !== undefined) {
        addBinding(importDecl.importClause.name, 'import', scopeNode, moduleSpecifier, isTypeOnly);
      }

      const named = importDecl.importClause?.namedBindings;

      if (named !== undefined) {
        if (named.kind === SyntaxKind.NamespaceImport) {
          addBinding(
            (named as Node & { name: Node }).name,
            'import',
            scopeNode,
            moduleSpecifier,
            isTypeOnly,
          );
        } else if (named.kind === SyntaxKind.NamedImports) {
          const elements = (named as Node & { elements: readonly Node[] }).elements;
          for (const element of elements) {
            const specifier = element as Node & {
              name: Node;
              propertyName?: Node;
              isTypeOnly?: boolean;
            };
            if (specifier.propertyName !== undefined) {
              propertyNameNodes.add(specifier.propertyName);
            }
            addBinding(
              specifier.name,
              'import',
              scopeNode,
              moduleSpecifier,
              isTypeOnly || specifier.isTypeOnly === true,
            );
          }
        }
      }
    }

    if (node.kind === SyntaxKind.VariableDeclaration) {
      const decl = node as Node & { name: Node };
      collectBindingPattern(decl.name, 'variable', getScopeNode(node));
    }

    if (
      (node.kind === SyntaxKind.FunctionDeclaration ||
        node.kind === SyntaxKind.ClassDeclaration) &&
      (node as Node & { name?: Node }).name !== undefined
    ) {
      addBinding(
        (node as Node & { name: Node }).name,
        node.kind === SyntaxKind.FunctionDeclaration ? 'function' : 'class',
        getScopeNode(node.parent),
      );
    }

    if (
      node.kind === SyntaxKind.Parameter &&
      (node as Node & { name: Node }).name.kind === SyntaxKind.Identifier
    ) {
      addBinding((node as Node & { name: Node }).name, 'parameter', getScopeNode(node));
    }

    if (node.kind === SyntaxKind.CatchClause) {
      const variable = (node as Node & { variableDeclaration?: Node }).variableDeclaration;
      if (variable !== undefined) {
        collectBindingPattern(
          (variable as Node & { name: Node }).name,
          'catch',
          getScopeNode(node),
        );
      }
    }

    if (
      node.kind === SyntaxKind.Identifier &&
      !declarationNameNodes.has(node) &&
      !propertyNameNodes.has(node)
    ) {
      const name = getIdentifierName(node);
      if (name !== undefined && name.length > 0) {
        references.push({ name, node, scopeNode: getScopeNode(node) });
      }
    }
  });

  const isUsed = (binding: ScopeBinding): boolean =>
    references.some(
      (reference) =>
        reference.name === binding.name &&
        reference.node !== binding.nameNode &&
        isWithinSameFunctionScope(reference.node, binding.nameNode),
    );

  return { bindings, references, isUsed };
}

function isWithinSameFunctionScope(left: Node, right: Node): boolean {
  return getFunctionRoot(left) === getFunctionRoot(right);
}

function getFunctionRoot(node: Node): Node {
  let current: Node = node;

  while (current.parent !== undefined) {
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

  return current;
}
