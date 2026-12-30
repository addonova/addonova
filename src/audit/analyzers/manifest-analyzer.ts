import type { AuditReportInput } from '../types.ts';

export interface ManifestAnalysisInput {
  readonly manifest: Readonly<Record<string, unknown>> | undefined;
  readonly manifestVersion: 2 | 3 | undefined;
}

const BROAD_HOST_PATTERNS = new Set([
  '<all_urls>',
  'http://*/*',
  'https://*/*',
  '*://*/*',
  'http://*/',
  'https://*/',
  'http://*',
  'https://*',
]);

const DANGEROUS_PERMISSIONS = new Set([
  'debugger',
  'nativeMessaging',
  'proxy',
  'clipboardRead',
  'clipboardWrite',
  'management',
  'webRequestBlocking',
  'declarativeNetRequestFeedback',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

export function analyzeManifest(input: ManifestAnalysisInput): {
  readonly permissions: readonly string[];
  readonly hostPermissions: readonly string[];
  readonly allUrlsPresent: boolean;
  readonly contentScriptMatches: readonly string[];
  readonly csp: string | undefined;
  readonly externallyConnectableMatches: readonly string[];
} {
  const manifest = input.manifest ?? {};
  const permissions = asStringArray(manifest.permissions);
  const hostPermissions = asStringArray(manifest.host_permissions);
  const contentScripts = Array.isArray(manifest.content_scripts)
    ? manifest.content_scripts
    : [];
  const contentScriptMatches = contentScripts.flatMap((entry) =>
    isRecord(entry) ? asStringArray(entry.matches) : [],
  );
  const externallyConnectable = isRecord(manifest.externally_connectable)
    ? manifest.externally_connectable
    : undefined;
  const externallyConnectableMatches = asStringArray(externallyConnectable?.matches);

  let csp: string | undefined;
  if (typeof manifest.content_security_policy === 'string') {
    csp = manifest.content_security_policy;
  } else if (isRecord(manifest.content_security_policy)) {
    const ext = manifest.content_security_policy.extension_pages;
    csp = typeof ext === 'string' ? ext : undefined;
  }

  const allUrlsPresent = [...permissions, ...hostPermissions, ...contentScriptMatches].some(
    (value) => value === '<all_urls>' || value === '*://*/*',
  );

  return {
    permissions,
    hostPermissions,
    allUrlsPresent,
    contentScriptMatches,
    csp,
    externallyConnectableMatches,
  };
}

export function isBroadHostPattern(pattern: string): boolean {
  return BROAD_HOST_PATTERNS.has(pattern) || pattern === '*://*/*/*';
}

export function isDangerousPermission(permission: string): boolean {
  return DANGEROUS_PERMISSIONS.has(permission);
}

export function hasUnsafeCsp(csp: string | undefined): boolean {
  if (csp === undefined) {
    return false;
  }
  return /'unsafe-eval'|script-src\s+[^;]*\b(?:https?:|http:|blob:|data:|\*)/i.test(csp);
}

export function manifestFinding(
  message: string,
  recommendation: string,
): Omit<AuditReportInput, 'node'> {
  return { message, recommendation, confidence: 'high', line: 1, column: 1 };
}
