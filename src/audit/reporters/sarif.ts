import type { AuditDiagnostic, AuditReport } from '../types.ts';

const SARIF_RULE_DESCRIPTIONS: Record<string, string> = {
  'no-eval': 'Avoid eval() / dynamic code execution.',
  'no-new-function': 'Avoid the Function() constructor.',
  'no-string-timer': 'Pass a function callback to setTimeout/setInterval.',
  'no-unsafe-innerhtml': 'Avoid unsafe innerHTML assignment.',
  'no-unsafe-outerhtml': 'Avoid unsafe outerHTML assignment.',
  'no-unsafe-insert-adjacent-html': 'Avoid unsafe insertAdjacentHTML().',
  'no-document-write': 'Avoid document.write().',
  'no-unsafe-script-injection': 'Avoid dynamic script src injection.',
  'no-hardcoded-secrets': 'Move hardcoded secrets out of source.',
  'no-hardcoded-private-keys': 'Rotate and remove embedded private keys.',
  'no-weak-crypto': 'Use strong cryptographic algorithms.',
  'no-insecure-random': 'Use crypto.getRandomValues() for sensitive values.',
  'no-sensitive-data-logging': 'Redact sensitive values before logging.',
  'no-unsafe-url-scheme': 'Avoid executable URL schemes.',
  'no-insecure-http': 'Use https:// for remote URLs.',
  'no-unsafe-postmessage': 'Specify an exact targetOrigin.',
  'no-excessive-permissions': 'Remove dangerous permissions.',
  'no-broad-host-permissions': 'Scope host permissions.',
  'no-all-urls': 'Replace <all_urls> with explicit patterns.',
  'no-broad-content-script-matches': 'Restrict content script matches.',
  'no-unsafe-externally-connectable': 'Restrict externally_connectable.',
  'no-unsafe-csp': 'Use a strict CSP.',
  'no-unvalidated-message-sender': 'Validate message sender identity.',
  'no-unvalidated-message-payload': 'Validate message payload shape/type.',
  'no-privileged-message-handler': 'Validate sender before privileged actions.',
  'no-unsafe-main-world-injection': 'Avoid MAIN-world injection.',
  'no-empty-catch': 'Handle errors in catch blocks.',
  'no-unhandled-promise': 'Await or handle promise rejections.',
  'no-unreachable-code': 'Remove unreachable code.',
  'no-constant-condition': 'Remove constant conditions.',
  'no-duplicate-declaration': 'Remove duplicate declarations.',
  'no-missing-listener-cleanup': 'Remove listeners on cleanup.',
  'no-missing-timer-cleanup': 'Clear timers on cleanup.',
  'no-unused-import': 'Remove unused imports.',
  'no-unused-variable': 'Remove unused variables.',
  'no-debug-console': 'Remove debug console statements.',
  'no-deprecated-api': 'Migrate off deprecated APIs.',
  'no-sync-work-in-event-handler': 'Defer heavy work out of event handlers.',
  'no-expensive-work-in-loop': 'Hoist or batch expensive loop work.',
  'parse-error': 'Fix syntax errors.',
  'internal-error': 'Report audit rule failure.',
};

function sarifLevel(severity: AuditDiagnostic['severity']): string {
  return severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : 'note';
}

export function formatSarifReport(report: AuditReport): string {
  const results = report.diagnostics
    .filter((d) => d.suppressed !== true)
    .map((d) => ({
      ruleId: d.ruleId,
      level: sarifLevel(d.severity),
      message: { text: d.message },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: d.filePath },
            region: {
              startLine: d.line,
              startColumn: d.column,
              ...(d.endLine === undefined ? {} : { endLine: d.endLine }),
              ...(d.endColumn === undefined ? {} : { endColumn: d.endColumn }),
            },
          },
        },
      ],
      ...(d.recommendation === undefined
        ? {}
        : { help: { text: d.recommendation } }),
      ...(d.confidence === undefined
        ? {}
        : { properties: { confidence: d.confidence } }),
    }));
  const rules = [...new Set(results.map((r) => r.ruleId))].sort((a, b) =>
    a.localeCompare(b),
  );

  return JSON.stringify(
    {
      version: '2.1.0',
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      runs: [
        {
          tool: {
            driver: {
              name: 'addonova audit',
              rules: rules.map((id) => ({
                id,
                shortDescription: {
                  text: SARIF_RULE_DESCRIPTIONS[id] ?? `Audit rule ${id}.`,
                },
              })),
            },
          },
          results,
        },
      ],
    },
    null,
    2,
  );
}
