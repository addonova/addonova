import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { matchesAny, matchesDirectory } from '../../core/glob.ts';
import { resolveAuditConfig } from '../config/loader.ts';
import type { ResolvedAuditPlan } from '../config/loader.ts';
import {
  AuditParser,
  isAuditSourceFile,
  normalizeParserPath,
} from '../parser/parser.ts';
import type { ParsedAuditFile } from '../parser/parser.ts';
import { compareDiagnostics, exceedsThreshold } from '../severity.ts';
import type {
  AuditDiagnostic,
  AuditReport,
  AuditRunOptions,
  AuditSummary,
} from '../types.ts';
import { createDefaultRegistry } from './rule-registry.ts';
import type { AuditRuleRegistry } from './rule-registry.ts';
import { runRulesOnFile } from './rule-runner.ts';
import { runManifestRules } from '../rules/browser-extension/manifest.ts';
import { AuditCache, hashAuditInputs } from './cache.ts';
import { applyFixes } from '../fixes/fix-engine.ts';

export interface RunAuditResult {
  readonly report: AuditReport;
  readonly files: readonly ParsedAuditFile[];
  readonly plan: ResolvedAuditPlan;
  readonly registry: AuditRuleRegistry;
  readonly fix?: ReturnType<typeof applyFixes>['result'];
}

export function discoverAuditFiles(
  root: string,
  targets: readonly string[] | undefined,
  ignorePatterns: readonly string[],
): readonly string[] {
  const rootPath = path.resolve(root);
  const collected = new Set<string>();
  const resolvedTargets =
    targets === undefined || targets.length === 0
      ? [rootPath]
      : targets.map((target) => path.resolve(rootPath, target));

  for (const target of resolvedTargets) {
    if (!statSafe(target)) {
      continue;
    }

    if (statSync(target).isFile()) {
      const relative = toRelativePosix(rootPath, target);
      if (isAuditSourceFile(target) && !matchesAny(relative, ignorePatterns)) {
        collected.add(normalizeParserPath(target));
      }
      continue;
    }

    walkDirectory(rootPath, target, ignorePatterns, collected);
  }

  return [...collected].sort((a, b) => a.localeCompare(b));
}

function getChangedFiles(root: string): readonly string[] | undefined {
  try {
    const commands = [
      'git diff --name-only --diff-filter=ACMRTUXB HEAD',
      'git diff --name-only --cached --diff-filter=ACMRTUXB',
      'git ls-files --others --exclude-standard',
    ];
    const env =
      process.platform === 'win32'
        ? {
            ...process.env,
            ComSpec: process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe',
            PATH: [
              process.env.PATH ?? '',
              'C:\\Windows\\System32',
              'C:\\Program Files\\Git\\cmd',
            ].join(';'),
          }
        : process.env;
    const files: string[] = [];

    for (const command of commands) {
      const out = execSync(command, {
        cwd: root,
        env,
        ...(process.platform === 'win32' ? { shell: env.ComSpec } : {}),
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'utf8',
      });

      for (const line of out.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
          files.push(normalizeParserPath(path.resolve(root, trimmed)));
        }
      }
    }

    return [...new Set(files)];
  } catch {
    return undefined;
  }
}

function walkDirectory(
  root: string,
  directory: string,
  ignorePatterns: readonly string[],
  collected: Set<string>,
): void {
  let entries;

  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    const relative = toRelativePosix(root, fullPath);

    if (matchesDirectory(relative, ignorePatterns) || matchesAny(relative, ignorePatterns)) {
      continue;
    }

    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
        continue;
      }
      walkDirectory(root, fullPath, ignorePatterns, collected);
      continue;
    }

    if (entry.isFile() && isAuditSourceFile(entry.name)) {
      collected.add(normalizeParserPath(fullPath));
    }
  }
}

function statSafe(filePath: string): boolean {
  try {
    statSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function toRelativePosix(root: string, filePath: string): string {
  return path.relative(root, filePath).replace(/\\/g, '/');
}

function analyzeFile(
  file: ParsedAuditFile,
  relativePath: string,
  registry: AuditRuleRegistry,
  plan: ResolvedAuditPlan,
  cache: AuditCache | undefined,
  cacheSignature: string,
  showSuppressions: boolean | undefined,
): readonly AuditDiagnostic[] {
  const cacheKey = hashAuditInputs([file.text, relativePath, cacheSignature]);
  const cached = cache?.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  const diagnostics = runRulesOnFile(
    file,
    relativePath,
    registry,
    plan,
    showSuppressions === undefined ? {} : { showSuppressions },
  );
  cache?.set(cacheKey, diagnostics);
  return diagnostics;
}

export function runAudit(
  options: AuditRunOptions,
  registry: AuditRuleRegistry = createDefaultRegistry(),
): RunAuditResult {
  const plan = resolveAuditConfig({
    ...(options.config === undefined ? {} : { userConfig: options.config }),
    registry,
    cli: {
      ...(options.categories === undefined ? {} : { categories: options.categories }),
      ...(options.rules === undefined ? {} : { rules: options.rules }),
      ...(options.severity === undefined ? {} : { severity: options.severity }),
      ...(options.failOn === undefined ? {} : { failOn: options.failOn }),
      ...(options.noCache === undefined ? {} : { noCache: options.noCache }),
    },
  });

  let files = discoverAuditFiles(
    options.root,
    options.targets,
    plan.config.ignorePatterns,
  );

  if (options.changed === true) {
    const changed = getChangedFiles(options.root);
    if (changed !== undefined) {
      const changedSet = new Set(changed);
      files = files.filter((file) => changedSet.has(file));
    }
  }

  const inputs = files.map((filePath) => ({
    filePath,
    text: readFileSync(filePath, 'utf8'),
  }));

  const cache = options.noCache === true ? undefined : new AuditCache(options.root);
  const activeRuleSignature = [...plan.activeRules.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, setting]) => `${id}:${setting.severity}:${JSON.stringify(setting.options)}`)
    .join('|');
  const cacheSignature = JSON.stringify({
    config: plan.config,
    activeRules: activeRuleSignature,
    severity: options.severity ?? null,
    showSuppressions: options.showSuppressions === true,
    manifest: options.manifest ?? null,
    manifestVersion: options.manifestVersion ?? null,
  });

  const parser = new AuditParser();
  let parsedFiles: readonly ParsedAuditFile[] = [];
  let diagnostics: AuditDiagnostic[] = [];

  try {
    parsedFiles = parser.parseFiles(inputs);

    for (const file of parsedFiles) {
      diagnostics.push(
        ...analyzeFile(
          file,
          toRelativePosix(options.root, file.filePath),
          registry,
          plan,
          cache,
          cacheSignature,
          options.showSuppressions,
        ),
      );
    }
  } finally {
    parser.dispose();
  }

  let fixResult: ReturnType<typeof applyFixes>['result'] | undefined;
  let updatedTexts: ReadonlyMap<string, string> | undefined;
  let byRelativePath: Map<string, string> | undefined;
  const wantsFix = options.fix === true || options.fixDryRun === true;

  if (wantsFix) {
    const fixable = diagnostics.filter(
      (diagnostic) => diagnostic.fix !== undefined && diagnostic.suppressed !== true,
    );
    byRelativePath = new Map<string, string>();

    for (const file of parsedFiles) {
      byRelativePath.set(toRelativePosix(options.root, file.filePath), file.text);
    }

    const applied = applyFixes(byRelativePath, fixable);
    fixResult = applied.result;
    updatedTexts = applied.updatedTexts;

    if (options.fix === true && options.fixDryRun !== true) {
      for (const [relativePath, text] of updatedTexts.entries()) {
        if (byRelativePath.get(relativePath) !== text) {
          writeFileSync(path.resolve(options.root, relativePath), text, 'utf8');
        }
      }
    }
  }

  if (
    options.fix === true &&
    options.fixDryRun !== true &&
    updatedTexts !== undefined &&
    byRelativePath !== undefined
  ) {
    const changed = new Map<string, string>();
    for (const [relativePath, text] of updatedTexts.entries()) {
      if (byRelativePath.get(relativePath) !== text) {
        changed.set(relativePath, text);
      }
    }

    if (changed.size > 0) {
      const changedPaths = new Set(
        [...changed.keys()].map((relativePath) =>
          normalizeParserPath(path.resolve(options.root, relativePath)),
        ),
      );
      const changedInputs = parsedFiles
        .filter((file) => changedPaths.has(normalizeParserPath(file.filePath)))
        .map((file) => ({
          filePath: file.filePath,
          text:
            changed.get(toRelativePosix(options.root, file.filePath)) ?? file.text,
        }));
      const reparse = new AuditParser();
      try {
        const reparsedFiles = reparse.parseFiles(changedInputs);
        const reparsedByPath = new Map(
          reparsedFiles.map((file) => [normalizeParserPath(file.filePath), file]),
        );
        diagnostics = diagnostics.filter(
          (diagnostic) => !changed.has(diagnostic.filePath),
        );
        parsedFiles = parsedFiles.map(
          (file) =>
            reparsedByPath.get(normalizeParserPath(file.filePath)) ?? file,
        );
        for (const file of reparsedFiles) {
          diagnostics.push(
            ...analyzeFile(
              file,
              toRelativePosix(options.root, file.filePath),
              registry,
              plan,
              cache,
              cacheSignature,
              options.showSuppressions,
            ),
          );
        }
      } finally {
        reparse.dispose();
      }
    }
  }

  if (
    options.manifest !== undefined &&
    (options.categories === undefined || options.categories.includes('browser-extension'))
  ) {
    diagnostics.push(
      ...runManifestRules(
        {
          manifest: options.manifest,
          manifestVersion: options.manifestVersion,
        },
        plan,
      ),
    );
  }

  if (options.severity !== undefined) {
    const allowedRank = { info: 1, warning: 2, error: 3 }[options.severity];
    diagnostics = diagnostics.filter(
      (diagnostic) =>
        diagnostic.category === 'parse' ||
        { info: 1, warning: 2, error: 3 }[diagnostic.severity] >= allowedRank,
    );
  }

  diagnostics = [...diagnostics].sort(compareDiagnostics);

  const summary: AuditSummary = {
    errors: diagnostics.filter((d) => d.severity === 'error' && !d.suppressed).length,
    warnings: diagnostics.filter((d) => d.severity === 'warning' && !d.suppressed).length,
    info: diagnostics.filter((d) => d.severity === 'info' && !d.suppressed).length,
    suppressed: diagnostics.filter((d) => d.suppressed === true).length,
    filesScanned: parsedFiles.length,
    parseErrors: diagnostics.filter((d) => d.category === 'parse' && d.ruleId === 'parse-error')
      .length,
  };

  const maxWarnings = options.maxWarnings;
  const failOn = plan.config.failOn;
  const exceedsMaxWarnings =
    maxWarnings !== undefined && summary.warnings > maxWarnings;
  const ok =
    summary.errors === 0 &&
    !exceedsMaxWarnings &&
    !diagnostics.some(
      (diagnostic) =>
        !diagnostic.suppressed && exceedsThreshold(diagnostic.severity, failOn),
    );

  cache?.save();

  return {
    report: {
      version: 1,
      diagnostics,
      summary,
      failOn,
      ...(maxWarnings === undefined ? {} : { maxWarnings }),
      ok,
    },
    files: parsedFiles,
    plan,
    registry,
    ...(fixResult === undefined ? {} : { fix: fixResult }),
  };
}
