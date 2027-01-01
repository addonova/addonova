import { NodeFlags, SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { getIdentifierName } from './ast-utils.ts';
import type { ParsedAuditFile } from './parser.ts';

export type BindingKind =
  | 'import'
  | 'variable'
  | 'function'
  | 'parameter'
  | 'class'
  | 'catch'
  | 'type';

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

interface LexicalScope {
  readonly node: Node;
  readonly parent: LexicalScope | undefined;
  readonly functionBoundary: boolean;
  readonly bindingsByName: Map<string, ScopeBinding[]>;
}

function isFunctionLikeKind(kind: number): boolean {
  return (
    kind === SyntaxKind.FunctionDeclaration ||
    kind === SyntaxKind.FunctionExpression ||
    kind === SyntaxKind.ArrowFunction ||
    kind === SyntaxKind.MethodDeclaration ||
    kind === SyntaxKind.Constructor ||
    kind === SyntaxKind.GetAccessor ||
    kind === SyntaxKind.SetAccessor ||
    kind === SyntaxKind.ClassStaticBlockDeclaration
  );
}

function isTypeContainerKind(kind: number): boolean {
  return (
    kind === SyntaxKind.ClassDeclaration ||
    kind === SyntaxKind.ClassExpression ||
    kind === SyntaxKind.InterfaceDeclaration ||
    kind === SyntaxKind.TypeAliasDeclaration ||
    kind === SyntaxKind.EnumDeclaration ||
    kind === SyntaxKind.ModuleDeclaration
  );
}

function isNonReferenceMemberKind(kind: number): boolean {
  return (
    kind === SyntaxKind.PropertyDeclaration ||
    kind === SyntaxKind.PropertySignature ||
    kind === SyntaxKind.MethodSignature ||
    kind === SyntaxKind.GetAccessor ||
    kind === SyntaxKind.SetAccessor ||
    kind === SyntaxKind.EnumMember
  );
}

function isJsxTagNameReference(name: string): boolean {
  const first = name[0];
  return first !== undefined && first === first.toUpperCase();
}

export function analyzeScope(file: ParsedAuditFile): ScopeAnalysis {
  const bindings: ScopeBinding[] = [];
  const references: ScopeReference[] = [];
  const usedBindingNodes = new Set<Node>();
  const root = file.sourceFile as unknown as Node;

  const createScope = (
    node: Node,
    parent: LexicalScope | undefined,
    functionBoundary = false,
  ): LexicalScope => ({
    node,
    parent,
    functionBoundary,
    bindingsByName: new Map(),
  });

  const rootScope = createScope(root, undefined, true);

  const addBinding = (
    nameNode: Node,
    kind: BindingKind,
    scope: LexicalScope,
    moduleSpecifier?: string,
    isTypeOnly = false,
  ): void => {
    const name = getIdentifierName(nameNode);
    if (name === undefined || name.length === 0) {
      return;
    }
    const binding: ScopeBinding = {
      name,
      nameNode,
      kind,
      scopeNode: scope.node,
      isTypeOnly,
      ...(moduleSpecifier === undefined ? {} : { moduleSpecifier }),
    };
    bindings.push(binding);
    const existing = scope.bindingsByName.get(name) ?? [];
    existing.push(binding);
    scope.bindingsByName.set(name, existing);
  };

  const getFunctionScope = (scope: LexicalScope): LexicalScope => {
    let current: LexicalScope | undefined = scope;
    while (current !== undefined) {
      if (current.functionBoundary) {
        return current;
      }
      current = current.parent;
    }
    return rootScope;
  };

  const collectBindingPattern = (
    pattern: Node,
    kind: BindingKind,
    scope: LexicalScope,
  ): void => {
    if (pattern.kind === SyntaxKind.Identifier) {
      addBinding(pattern, kind, scope);
      return;
    }
    if (pattern.kind === SyntaxKind.BindingElement) {
      const name = (pattern as Node & { name?: Node }).name;
      if (name !== undefined) {
        collectBindingPattern(name, kind, scope);
      }
      return;
    }
    if (
      pattern.kind === SyntaxKind.ObjectBindingPattern ||
      pattern.kind === SyntaxKind.ArrayBindingPattern
    ) {
      pattern.forEachChild((child) => {
        collectBindingPattern(child, kind, scope);
        return undefined;
      });
    }
  };

  const declareTypeParameters = (node: Node, scope: LexicalScope): void => {
    const typeParameters = (node as Node & { typeParameters?: readonly Node[] })
      .typeParameters;
    for (const parameter of typeParameters ?? []) {
      const name = (parameter as Node & { name?: Node }).name;
      if (name !== undefined) {
        addBinding(name, 'type', scope);
      }
    }
  };

  const declareParameters = (node: Node, scope: LexicalScope): void => {
    const parameters = (node as Node & { parameters?: readonly Node[] }).parameters;
    for (const parameter of parameters ?? []) {
      const name = (parameter as Node & { name?: Node }).name;
      if (name !== undefined) {
        collectBindingPattern(name, 'parameter', scope);
      }
    }
  };

  const declareVariableDeclarationList = (
    list: Node,
    scope: LexicalScope,
  ): void => {
    const flags = (list as Node & { flags?: number }).flags ?? 0;
    const target = (flags & NodeFlags.BlockScoped) === 0
      ? getFunctionScope(scope)
      : scope;
    const declarations = (list as Node & { declarations?: readonly Node[] })
      .declarations;
    for (const declaration of declarations ?? []) {
      const name = (declaration as Node & { name?: Node }).name;
      if (name !== undefined) {
        collectBindingPattern(name, 'variable', target);
      }
    }
  };

  const declareImport = (node: Node, scope: LexicalScope): void => {
    const importDecl = node as Node & {
      importClause?: Node & {
        name?: Node;
        namedBindings?: Node;
        isTypeOnly?: boolean;
      };
      moduleSpecifier?: Node;
    };
    const clause = importDecl.importClause;
    if (clause === undefined) {
      return;
    }
    const moduleSpecifier = getIdentifierName(importDecl.moduleSpecifier);
    const isTypeOnly = clause.isTypeOnly === true;
    if (clause.name !== undefined) {
      addBinding(clause.name, 'import', scope, moduleSpecifier, isTypeOnly);
    }
    const named = clause.namedBindings;
    if (named?.kind === SyntaxKind.NamespaceImport) {
      const name = (named as Node & { name?: Node }).name;
      if (name !== undefined) {
        addBinding(name, 'import', scope, moduleSpecifier, isTypeOnly);
      }
    } else if (named?.kind === SyntaxKind.NamedImports) {
      const elements = (named as Node & { elements?: readonly Node[] }).elements;
      for (const element of elements ?? []) {
        const specifier = element as Node & { name?: Node; isTypeOnly?: boolean };
        if (specifier.name !== undefined) {
          addBinding(
            specifier.name,
            'import',
            scope,
            moduleSpecifier,
            isTypeOnly || specifier.isTypeOnly === true,
          );
        }
      }
    }
  };

  const declareStatement = (statement: Node, scope: LexicalScope): void => {
    if (statement.kind === SyntaxKind.VariableStatement) {
      const list = (statement as Node & { declarationList?: Node }).declarationList;
      if (list !== undefined) {
        declareVariableDeclarationList(list, scope);
      }
      return;
    }
    if (statement.kind === SyntaxKind.ImportDeclaration) {
      declareImport(statement, scope);
      return;
    }
    if (statement.kind === SyntaxKind.ImportEqualsDeclaration) {
      const name = (statement as Node & { name?: Node }).name;
      if (name !== undefined) {
        addBinding(name, 'import', scope);
      }
      return;
    }
    if (
      statement.kind === SyntaxKind.FunctionDeclaration ||
      statement.kind === SyntaxKind.ClassDeclaration ||
      statement.kind === SyntaxKind.InterfaceDeclaration ||
      statement.kind === SyntaxKind.TypeAliasDeclaration ||
      statement.kind === SyntaxKind.EnumDeclaration ||
      statement.kind === SyntaxKind.ModuleDeclaration
    ) {
      const name = (statement as Node & { name?: Node }).name;
      if (name !== undefined) {
        const kind: BindingKind =
          statement.kind === SyntaxKind.FunctionDeclaration
            ? 'function'
            : statement.kind === SyntaxKind.ClassDeclaration ||
                statement.kind === SyntaxKind.EnumDeclaration
              ? 'class'
              : 'type';
        addBinding(name, kind, scope);
      }
    }
  };

  const declareForBindings = (node: Node, scope: LexicalScope): void => {
    const forNode = node as Node & {
      initializer?: Node;
      initialExpression?: Node;
      variableDeclaration?: Node;
    };
    const declaration =
      forNode.initializer ??
      forNode.initialExpression ??
      forNode.variableDeclaration;
    if (declaration === undefined) {
      return;
    }
    if (declaration.kind === SyntaxKind.VariableDeclarationList) {
      declareVariableDeclarationList(declaration, scope);
      return;
    }
    if (declaration.kind === SyntaxKind.VariableDeclaration) {
      const list = declaration.parent as Node & { flags?: number } | undefined;
      const isVar = ((list?.flags ?? 0) & NodeFlags.BlockScoped) === 0;
      const target = isVar ? getFunctionScope(scope) : scope;
      const name = (declaration as Node & { name?: Node }).name;
      if (name !== undefined) {
        collectBindingPattern(name, 'variable', target);
      }
    }
  };

  const addReference = (nameNode: Node, scope: LexicalScope): void => {
    const name = getIdentifierName(nameNode);
    if (name === undefined || name.length === 0) {
      return;
    }
    references.push({ name, node: nameNode, scopeNode: scope.node });
    let current: LexicalScope | undefined = scope;
    while (current !== undefined) {
      const candidates = current.bindingsByName.get(name);
      if (candidates !== undefined) {
        for (const binding of candidates) {
          usedBindingNodes.add(binding.nameNode);
        }
        return;
      }
      current = current.parent;
    }
  };

  const visitChildren = (
    current: Node,
    childScope: LexicalScope,
    skipName = false,
  ): void => {
    const name = (current as Node & { name?: Node }).name;
    current.forEachChild((child) => {
      if (skipName && child === name) {
        return undefined;
      }
      visit(child, childScope);
      return undefined;
    });
  };

  const visit = (node: Node, scope: LexicalScope): void => {
    switch (node.kind) {
      case SyntaxKind.SourceFile: {
        for (const statement of (node as Node & { statements?: readonly Node[] })
          .statements ?? []) {
          declareStatement(statement, rootScope);
        }
        visitChildren(node, rootScope);
        return;
      }
      case SyntaxKind.Block:
      case SyntaxKind.CaseBlock:
      case SyntaxKind.ModuleBlock: {
        const childScope = createScope(node, scope);
        const statements = (node as Node & { statements?: readonly Node[] }).statements;
        for (const statement of statements ?? []) {
          declareStatement(statement, childScope);
        }
        if (statements === undefined) {
          const clauses = (node as Node & { clauses?: readonly Node[] }).clauses ?? [];
          for (const clause of clauses) {
            for (const statement of (
              clause as Node & { statements?: readonly Node[] }
            ).statements ?? []) {
              declareStatement(statement, childScope);
            }
          }
        }
        visitChildren(node, childScope);
        return;
      }
      case SyntaxKind.ForStatement:
      case SyntaxKind.ForInStatement:
      case SyntaxKind.ForOfStatement: {
        const childScope = createScope(node, scope);
        declareForBindings(node, childScope);
        visitChildren(node, childScope);
        return;
      }
      case SyntaxKind.SwitchStatement: {
        const expression = (node as Node & { expression?: Node }).expression;
        if (expression !== undefined) {
          visit(expression, scope);
        }
        const caseBlock = (node as Node & { caseBlock?: Node }).caseBlock;
        if (caseBlock !== undefined) {
          visit(caseBlock, scope);
        }
        return;
      }
      case SyntaxKind.CatchClause: {
        const childScope = createScope(node, scope);
        const variableDeclaration = (
          node as Node & { variableDeclaration?: Node }
        ).variableDeclaration;
        if (variableDeclaration !== undefined) {
          const name = (variableDeclaration as Node & { name?: Node }).name;
          if (name !== undefined) {
            collectBindingPattern(name, 'catch', childScope);
          }
        }
        visitChildren(node, childScope);
        return;
      }
      case SyntaxKind.VariableDeclaration: {
        const initializer = (node as Node & { initializer?: Node }).initializer;
        if (initializer !== undefined) {
          visit(initializer, scope);
        }
        return;
      }
      case SyntaxKind.Parameter: {
        const parameter = node as Node & {
          type?: Node;
          initializer?: Node;
          decorators?: readonly Node[];
        };
        if (parameter.type !== undefined) {
          visit(parameter.type, scope);
        }
        if (parameter.initializer !== undefined) {
          visit(parameter.initializer, scope);
        }
        for (const decorator of parameter.decorators ?? []) {
          visit(decorator, scope);
        }
        return;
      }
      case SyntaxKind.BindingElement: {
        const element = node as Node & {
          propertyName?: Node;
          initializer?: Node;
        };
        if (element.propertyName !== undefined) {
          visit(element.propertyName, scope);
        }
        if (element.initializer !== undefined) {
          visit(element.initializer, scope);
        }
        return;
      }
      case SyntaxKind.TypeParameter: {
        visitChildren(node, scope, true);
        return;
      }
      case SyntaxKind.ComputedPropertyName: {
        const expression = (node as Node & { expression?: Node }).expression;
        if (expression !== undefined) {
          visit(expression, scope);
        }
        return;
      }
      case SyntaxKind.PropertyAccessExpression: {
        const expression = (node as Node & { expression?: Node }).expression;
        if (expression !== undefined) {
          visit(expression, scope);
        }
        return;
      }
      case SyntaxKind.PropertyAssignment: {
        const property = node as Node & {
          name?: Node;
          initializer?: Node;
        };
        if (property.name?.kind === SyntaxKind.ComputedPropertyName) {
          visit(property.name, scope);
        }
        if (property.initializer !== undefined) {
          visit(property.initializer, scope);
        }
        return;
      }
      case SyntaxKind.ShorthandPropertyAssignment: {
        const shorthand = node as Node & {
          name: Node;
          objectAssignmentInitializer?: Node;
        };
        addReference(shorthand.name, scope);
        if (shorthand.objectAssignmentInitializer !== undefined) {
          visit(shorthand.objectAssignmentInitializer, scope);
        }
        return;
      }
      case SyntaxKind.SpreadAssignment: {
        const expression = (node as Node & { expression?: Node }).expression;
        if (expression !== undefined) {
          visit(expression, scope);
        }
        return;
      }
      case SyntaxKind.ExportSpecifier: {
        const specifier = node as Node & { propertyName?: Node; name?: Node };
        const local = specifier.propertyName ?? specifier.name;
        if (local !== undefined) {
          addReference(local, scope);
        }
        return;
      }
      case SyntaxKind.QualifiedName: {
        const left = (node as Node & { left?: Node }).left;
        if (left !== undefined) {
          visit(left, scope);
        }
        return;
      }
      case SyntaxKind.ExportDeclaration: {
        const exportDecl = node as Node & { moduleSpecifier?: Node };
        if (exportDecl.moduleSpecifier === undefined) {
          visitChildren(node, scope);
        }
        return;
      }
      case SyntaxKind.LabeledStatement: {
        const statement = (node as Node & { statement?: Node }).statement;
        if (statement !== undefined) {
          visit(statement, scope);
        }
        return;
      }
      case SyntaxKind.JsxAttribute: {
        const initializer = (node as Node & { initializer?: Node }).initializer;
        if (initializer !== undefined) {
          visit(initializer, scope);
        }
        return;
      }
      case SyntaxKind.MetaProperty:
      case SyntaxKind.ImportDeclaration:
      case SyntaxKind.ImportEqualsDeclaration:
      case SyntaxKind.ImportSpecifier:
      case SyntaxKind.NamespaceImport:
      case SyntaxKind.ImportClause:
      case SyntaxKind.NamedImports:
      case SyntaxKind.BreakStatement:
      case SyntaxKind.ContinueStatement:
      case SyntaxKind.JsxNamespacedName:
      case SyntaxKind.JsxClosingElement:
        return;
      case SyntaxKind.JsxOpeningElement:
      case SyntaxKind.JsxSelfClosingElement: {
        const tagName = (node as Node & { tagName?: Node }).tagName;
        if (tagName?.kind === SyntaxKind.Identifier) {
          const name = getIdentifierName(tagName);
          if (name !== undefined && isJsxTagNameReference(name)) {
            addReference(tagName, scope);
          }
        }
        node.forEachChild((child) => {
          if (child === tagName) {
            return undefined;
          }
          visit(child, scope);
          return undefined;
        });
        return;
      }
      case SyntaxKind.Identifier: {
        addReference(node, scope);
        return;
      }
      default: {
        if (isFunctionLikeKind(node.kind)) {
          const childScope = createScope(node, scope, true);
          if (node.kind === SyntaxKind.FunctionExpression) {
            const name = (node as Node & { name?: Node }).name;
            if (name !== undefined) {
              addBinding(name, 'function', childScope);
            }
          }
          declareTypeParameters(node, childScope);
          declareParameters(node, childScope);
          visitChildren(node, childScope, true);
          return;
        }
        if (isTypeContainerKind(node.kind)) {
          const childScope = createScope(node, scope);
          if (node.kind === SyntaxKind.ClassExpression) {
            const name = (node as Node & { name?: Node }).name;
            if (name !== undefined) {
              addBinding(name, 'class', childScope);
            }
          }
          declareTypeParameters(node, childScope);
          visitChildren(node, childScope, true);
          return;
        }
        if (isNonReferenceMemberKind(node.kind)) {
          const name = (node as Node & { name?: Node }).name;
          if (name?.kind === SyntaxKind.ComputedPropertyName) {
            visit(name, scope);
          }
          visitChildren(node, scope, name?.kind !== SyntaxKind.ComputedPropertyName);
          return;
        }
        if (
          node.kind >= SyntaxKind.FirstJSDocNode &&
          node.kind <= SyntaxKind.LastJSDocNode
        ) {
          return;
        }
        visitChildren(node, scope);
        return;
      }
    }
  };

  visit(root, rootScope);

  return {
    bindings,
    references,
    isUsed(binding: ScopeBinding): boolean {
      return usedBindingNodes.has(binding.nameNode);
    },
  };
}
