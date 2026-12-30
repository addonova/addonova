import { SyntaxKind } from 'typescript/ast';
import type { Node } from 'typescript/ast';

import { analyzeDataFlow } from '../../analyzers/data-flow-analyzer.ts';
import {
  getBinaryInfo,
  getCallInfo,
  getIdentifierName,
  getNodeLocation,
  getStaticMemberPath,
  getStringValue,
  relatedLocation,
  unwrapExpression,
  walkAst,
} from '../../parser/ast-utils.ts';
import type { AuditReportInput, AuditRule, AuditRuleContext } from '../../types.ts';

const SANITIZERS = new Set([
  'DOMPurify.sanitize',
  'sanitizeHtml',
  'sanitizeHTML',
  'escapeHtml',
  'escapeHTML',
  'encodeURIComponent',
  'Number',
  'Boolean',
]);

function getRootNode(node: Node): Node {
  let current: Node = node;
  while (current.parent !== undefined) {
    current = current.parent;
  }
  return current;
}

function isStaticExpression(
  node: Node | undefined,
  visited = new Set<Node>(),
): boolean {
  const expression = unwrapExpression(node);
  if (expression === undefined || visited.has(expression)) {
    return false;
  }
  visited.add(expression);

  if (
    expression.kind === SyntaxKind.StringLiteral ||
    expression.kind === SyntaxKind.NoSubstitutionTemplateLiteral ||
    expression.kind === SyntaxKind.NumericLiteral ||
    expression.kind === SyntaxKind.BigIntLiteral ||
    expression.kind === SyntaxKind.TrueKeyword ||
    expression.kind === SyntaxKind.FalseKeyword ||
    expression.kind === SyntaxKind.NullKeyword
  ) {
    return true;
  }

  if (expression.kind === SyntaxKind.TemplateExpression) {
    const template = expression as Node & { templateSpans: readonly Node[] };
    return template.templateSpans.every((span) =>
      isStaticExpression((span as Node & { expression: Node }).expression, visited),
    );
  }

  if (expression.kind === SyntaxKind.BinaryExpression) {
    const binary = getBinaryInfo(expression);
    return (
      binary !== undefined &&
      binary.operator === SyntaxKind.PlusToken &&
      isStaticExpression(binary.left, visited) &&
      isStaticExpression(binary.right, visited)
    );
  }

  if (expression.kind === SyntaxKind.Identifier) {
    const name = getIdentifierName(expression);
    if (name === undefined) {
      return false;
    }

    const root = getRootNode(expression);
    let foundInitializer = false;
    let allStatic = true;

    walkAst(root, (candidate) => {
      if (candidate.kind !== SyntaxKind.VariableDeclaration) {
        return;
      }
      const decl = candidate as Node & { name: Node; initializer?: Node };
      if (
        getIdentifierName(decl.name) !== name ||
        decl.initializer === undefined ||
        decl.name.getStart() >= expression.getStart()
      ) {
        return;
      }
      foundInitializer = true;
      if (!isStaticExpression(decl.initializer, visited)) {
        allStatic = false;
      }
    });

    return foundInitializer && allStatic;
  }

  return false;
}

function isSanitizedExpression(node: Node | undefined): boolean {
  const call = getCallInfo(node);
  if (call?.calleePath !== undefined && SANITIZERS.has(call.calleePath)) {
    return true;
  }
  const memberPath = getStaticMemberPath(node);
  return (
    memberPath !== undefined &&
    (memberPath.endsWith('.textContent') || memberPath.endsWith('.innerText'))
  );
}

function reportUnsafeHtmlSink(
  context: AuditRuleContext,
  sink: Node,
  value: Node,
  message: string,
): void {
  if (isStaticExpression(value) || isSanitizedExpression(value)) {
    return;
  }

  const analysis = analyzeDataFlow(context.file);
  const source = analysis.findTaintSource(value);

  const input: AuditReportInput = {
    message,
    node: sink,
    ...getNodeLocation(context.file, sink),
    confidence: source === undefined ? 'medium' : 'high',
    ...(source === undefined
      ? {}
      : {
          relatedLocations: [
            relatedLocation(
              context.file,
              source.node,
              `Untrusted data enters from ${source.description}.`,
            ),
          ],
        }),
  };

  context.report(input);
}

function checkMemberAssignment(
  context: AuditRuleContext,
  suffix: string,
  message: string,
): void {
  const root = context.file.sourceFile as unknown as Node;
  walkAst(root, (node) => {
    const binary = getBinaryInfo(node);
    if (binary === undefined) {
      return;
    }

    if (
      binary.operator !== SyntaxKind.EqualsToken &&
      binary.operator !== SyntaxKind.PlusEqualsToken
    ) {
      return;
    }

    const targetPath = getStaticMemberPath(binary.left);
    if (targetPath === undefined || !targetPath.endsWith(suffix)) {
      return;
    }

    reportUnsafeHtmlSink(context, node, binary.right, message);
  });
}

export const noUnsafeInnerHtmlRule: AuditRule = {
  meta: {
    id: 'no-unsafe-innerhtml',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow assigning dynamic values to innerHTML.',
    rationale: 'innerHTML parses markup and can execute injected scripts or event handlers.',
    recommendation: 'Use textContent for plain text or sanitize HTML with DOMPurify.sanitize().',
  },
  check(context) {
    checkMemberAssignment(
      context,
      '.innerHTML',
      'Avoid assigning dynamic content to innerHTML; sanitize HTML or use textContent.',
    );
  },
};

export const noUnsafeOuterHtmlRule: AuditRule = {
  meta: {
    id: 'no-unsafe-outerhtml',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow assigning dynamic values to outerHTML.',
    rationale: 'outerHTML parses markup in the document context and enables DOM XSS.',
    recommendation: 'Replace the element instead of injecting raw markup, or sanitize the HTML.',
  },
  check(context) {
    checkMemberAssignment(
      context,
      '.outerHTML',
      'Avoid assigning dynamic content to outerHTML; sanitize HTML first.',
    );
  },
};

export const noUnsafeInsertAdjacentHtmlRule: AuditRule = {
  meta: {
    id: 'no-unsafe-insert-adjacent-html',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow dynamic HTML insertion via insertAdjacentHTML().',
    rationale: 'insertAdjacentHTML() parses raw HTML and is a common DOM XSS sink.',
    recommendation: 'Use textContent / createTextNode, or sanitize with DOMPurify.sanitize().',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (
        call === undefined ||
        (call.calleeName !== 'insertAdjacentHTML' &&
          call.calleePath?.endsWith('.insertAdjacentHTML') !== true)
      ) {
        return;
      }

      const html = call.arguments[1];
      if (html === undefined) {
        return;
      }

      reportUnsafeHtmlSink(
        context,
        node,
        html,
        'Avoid passing dynamic HTML to insertAdjacentHTML(); sanitize or use text nodes.',
      );
    });
  },
};

export const noDocumentWriteRule: AuditRule = {
  meta: {
    id: 'no-document-write',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow document.write() and document.writeln().',
    rationale: 'document.write() injects markup into the parsing stream and is blocked in extensions.',
    recommendation: 'Use DOM APIs such as appendChild() with sanitized or text-only content.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    const blocked = new Set([
      'document.write',
      'document.writeln',
      'window.document.write',
      'window.document.writeln',
    ]);

    walkAst(root, (node) => {
      const call = getCallInfo(node);
      if (call?.calleePath !== undefined && blocked.has(call.calleePath)) {
        context.report({
          message: 'Avoid document.write()/writeln(); use safe DOM APIs instead.',
          node,
          ...getNodeLocation(context.file, node),
          confidence: 'high',
        });
      }
    });
  },
};

export const noUnsafeScriptInjectionRule: AuditRule = {
  meta: {
    id: 'no-unsafe-script-injection',
    category: 'security',
    defaultSeverity: 'error',
    description: 'Disallow setting a dynamic src on script elements.',
    rationale: 'Dynamic script src loads arbitrary code into the extension origin.',
    recommendation: 'Bundle scripts locally and load them via static URLs from chrome-extension://.',
  },
  check(context) {
    const root = context.file.sourceFile as unknown as Node;
    const scriptVariables = new Set<string>();

    walkAst(root, (node) => {
      if (node.kind !== SyntaxKind.VariableDeclaration) {
        return;
      }
      const decl = node as Node & { name: Node; initializer?: Node };
      const name = getIdentifierName(decl.name);
      const init = getCallInfo(decl.initializer);
      if (
        name === undefined ||
        init === undefined ||
        init.calleePath !== 'document.createElement'
      ) {
        return;
      }
      const tag = getStringValue(init.arguments[0]);
      if (tag?.toLowerCase() === 'script') {
        scriptVariables.add(name);
      }
    });

    if (scriptVariables.size === 0) {
      return;
    }

    walkAst(root, (node) => {
      const binary = getBinaryInfo(node);
      if (binary !== undefined && binary.operator === SyntaxKind.EqualsToken) {
        const path = getStaticMemberPath(binary.left);
        const base = path?.split('.')[0];
        if (
          path !== undefined &&
          base !== undefined &&
          scriptVariables.has(base) &&
          path.endsWith('.src')
        ) {
          reportUnsafeHtmlSink(
            context,
            node,
            binary.right,
            'Avoid setting a dynamic src on a dynamically created script element.',
          );
        }
      }

      const call = getCallInfo(node);
      if (call?.calleeName === 'setAttribute') {
        const base = call.calleePath?.split('.')[0];
        const attr = getStringValue(call.arguments[0]);
        const value = call.arguments[1];
        if (
          base !== undefined &&
          scriptVariables.has(base) &&
          attr?.toLowerCase() === 'src' &&
          value !== undefined
        ) {
          reportUnsafeHtmlSink(
            context,
            node,
            value,
            'Avoid setting a dynamic src attribute on a dynamically created script element.',
          );
        }
      }
    });
  },
};

export const domInjectionRules: readonly AuditRule[] = [
  noUnsafeInnerHtmlRule,
  noUnsafeOuterHtmlRule,
  noUnsafeInsertAdjacentHtmlRule,
  noDocumentWriteRule,
  noUnsafeScriptInjectionRule,
];
