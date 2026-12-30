import type { AuditDiagnostic, AuditRule, AuditRuleMeta } from '../../types.ts';
import {
  analyzeManifest,
  hasUnsafeCsp,
  isBroadHostPattern,
  isDangerousPermission,
} from '../../analyzers/manifest-analyzer.ts';
import type { ResolvedAuditPlan } from '../../config/loader.ts';

export interface ManifestRuleContext {
  readonly manifest: Readonly<Record<string, unknown>> | undefined;
  readonly manifestVersion: 2 | 3 | undefined;
}

function meta(
  id: string,
  defaultSeverity: AuditRuleMeta['defaultSeverity'],
  description: string,
  rationale: string,
  recommendation: string,
): AuditRuleMeta {
  return { id, category: 'browser-extension', defaultSeverity, description, rationale, recommendation };
}

export const manifestRuleMetas = {
  noExcessivePermissions: meta(
    'no-excessive-permissions', 'warning',
    'Warn on dangerous extension permissions.',
    'Overly powerful permissions increase impact if the extension is compromised.',
    'Remove unused dangerous permissions and prefer optional/activeTab-scoped access.',
  ),
  noBroadHostPermissions: meta(
    'no-broad-host-permissions', 'warning',
    'Warn on broad host permissions.',
    'Broad host permissions expose user data across many sites.',
    'Scope host permissions to the minimum required origins.',
  ),
  noAllUrls: meta(
    'no-all-urls', 'warning',
    'Disallow <all_urls> / *://*/* permissions and matches.',
    'All-sites access is rarely necessary and is high risk.',
    'Replace <all_urls> with explicit site patterns.',
  ),
  noBroadContentScriptMatches: meta(
    'no-broad-content-script-matches', 'warning',
    'Warn when content scripts run on broad URL patterns.',
    'Broad content script matches increase attack surface and performance cost.',
    'Restrict content_scripts.matches to specific sites/pages.',
  ),
  noUnsafeExternallyConnectable: meta(
    'no-unsafe-externally-connectable', 'error',
    'Disallow wildcard externally_connectable matches.',
    'Wildcard externally_connectable allows arbitrary websites/extensions to message your extension.',
    'List only trusted extension IDs or exact origin patterns.',
  ),
  noUnsafeCsp: meta(
    'no-unsafe-csp', 'warning',
    'Warn on unsafe CSP in extension manifest.',
    'unsafe-eval or remote script sources weaken extension isolation.',
    'Remove unsafe-eval/remote script sources and bundle scripts locally.',
  ),
} as const satisfies Record<string, AuditRuleMeta>;

export const manifestRules: readonly AuditRule[] = Object.values(manifestRuleMetas).map((m) => ({
  meta: m,
  check() {
    // handled by runManifestRules (manifest-aware context)
  },
}));

function makeDiag(
  meta: AuditRuleMeta,
  severity: 'error' | 'warning' | 'info',
  message: string,
  recommendation: string,
): AuditDiagnostic {
  return {
    ruleId: meta.id,
    severity,
    category: 'browser-extension',
    message,
    filePath: 'manifest.json',
    line: 1,
    column: 1,
    confidence: 'high',
    recommendation,
  };
}

export function runManifestRules(
  context: ManifestRuleContext,
  plan?: ResolvedAuditPlan,
): readonly AuditDiagnostic[] {
  if (context.manifest === undefined) {
    return [];
  }
  const analysis = analyzeManifest(context);
  const diagnostics: AuditDiagnostic[] = [];

  const isActive = (ruleId: string): { active: boolean; severity: 'error' | 'warning' | 'info' } => {
    if (plan === undefined) {
      const m = Object.values(manifestRuleMetas).find((x) => x.id === ruleId);
      const sev = m?.defaultSeverity as string | undefined;
      if (sev === undefined || sev === 'off') return { active: false, severity: 'warning' };
      return { active: true, severity: sev as 'error' | 'warning' | 'info' };
    }
    const setting = plan.activeRules.get(ruleId);
    if (setting === undefined) {
      return { active: false, severity: 'warning' };
    }
    const sev = setting.severity as string;
    if (sev === 'off') return { active: false, severity: 'warning' };
    return { active: true, severity: sev as 'error' | 'warning' | 'info' };
  };

  const emit = (m: AuditRuleMeta, message: string, recommendation: string): void => {
    const s = isActive(m.id);
    if (!s.active) return;
    diagnostics.push(makeDiag(m, s.severity, message, recommendation));
  };

  for (const permission of analysis.permissions) {
    if (isDangerousPermission(permission)) {
      emit(
        manifestRuleMetas.noExcessivePermissions,
        `Potentially excessive permission "${permission}" declared in manifest.`,
        `Remove "${permission}" unless it is strictly required; prefer narrower APIs.`,
      );
    }
  }

  for (const pattern of [...analysis.permissions, ...analysis.hostPermissions]) {
    if (isBroadHostPattern(pattern) && pattern !== '<all_urls>' && pattern !== '*://*/*') {
      emit(
        manifestRuleMetas.noBroadHostPermissions,
        `Broad host permission pattern "${pattern}" detected.`,
        'Limit host permissions to explicit origins required by the extension.',
      );
    }
  }

  if (analysis.allUrlsPresent) {
    emit(
      manifestRuleMetas.noAllUrls,
      'Manifest grants access to all URLs (<all_urls> / *://*/*).',
      'Replace all-URLs access with explicit host patterns.',
    );
  }

  for (const match of analysis.contentScriptMatches) {
    if (isBroadHostPattern(match)) {
      emit(
        manifestRuleMetas.noBroadContentScriptMatches,
        `Content script matches broad pattern "${match}".`,
        'Restrict content script matches to specific domains or paths.',
      );
    }
  }

  for (const match of analysis.externallyConnectableMatches) {
    if (match === '*' || match === '<all_urls>' || match.includes('*://*/*')) {
      emit(
        manifestRuleMetas.noUnsafeExternallyConnectable,
        `externally_connectable allows broad match "${match}".`,
        'Restrict externally_connectable to trusted, explicit origins/extensions.',
      );
    }
  }

  if (hasUnsafeCsp(analysis.csp)) {
    emit(
      manifestRuleMetas.noUnsafeCsp,
      'Manifest CSP allows unsafe script evaluation or remote scripts.',
      'Use a strict CSP without unsafe-eval and without remote script hosts.',
    );
  }

  void context.manifestVersion;
  return diagnostics;
}
