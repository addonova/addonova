import type { AuditDiagnostic, AuditTextEdit } from '../types.ts';

export interface ApplyFixesOptions {
  readonly dryRun: boolean;
}

export interface FileFixResult {
  readonly filePath: string;
  readonly applied: number;
  readonly skipped: number;
  readonly conflicts: number;
}

export interface FixRunResult {
  readonly files: readonly FileFixResult[];
  readonly applied: number;
  readonly skipped: number;
  readonly conflicts: number;
}

function compareEdits(a: AuditTextEdit, b: AuditTextEdit): number {
  return a.start - b.start || a.end - b.end || a.text.localeCompare(b.text);
}

function overlaps(a: AuditTextEdit, b: AuditTextEdit): boolean {
  return a.start < b.end && b.start < a.end;
}

export function applyFixes(
  fileTexts: ReadonlyMap<string, string>,
  diagnostics: readonly AuditDiagnostic[],
): { readonly result: FixRunResult; readonly updatedTexts: ReadonlyMap<string, string> } {
  const byFile = new Map<string, AuditTextEdit[]>();
  let skipped = 0;

  for (const diagnostic of diagnostics) {
    if (diagnostic.suppressed === true || diagnostic.fix === undefined) {
      continue;
    }
    if (diagnostic.fix.edits.length === 0) {
      skipped += 1;
      continue;
    }
    const list = byFile.get(diagnostic.filePath) ?? [];
    list.push(...diagnostic.fix.edits);
    byFile.set(diagnostic.filePath, list);
  }

  const updatedTexts = new Map<string, string>(fileTexts);
  const fileResults: FileFixResult[] = [];
  let appliedTotal = 0;
  let skippedTotal = skipped;
  let conflictTotal = 0;

  for (const [filePath, edits] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const original = updatedTexts.get(filePath);
    if (original === undefined) {
      skippedTotal += edits.length;
      fileResults.push({ filePath, applied: 0, skipped: edits.length, conflicts: 0 });
      continue;
    }

    const sorted = [...edits].sort(compareEdits);
    const accepted: AuditTextEdit[] = [];
    let conflicts = 0;
    let fileSkipped = 0;
    let last: AuditTextEdit | undefined;

    for (const edit of sorted) {
      if (last !== undefined && last.start === edit.start && last.end === edit.end && last.text === edit.text) {
        fileSkipped += 1;
        continue;
      }
      if (last !== undefined && overlaps(last, edit)) {
        conflicts += 1;
        continue;
      }
      accepted.push(edit);
      last = edit;
    }

    let next = original;
    let appliedCount = 0;
    for (const edit of [...accepted].sort((a, b) => b.start - a.start || b.end - a.end)) {
      if (edit.start < 0 || edit.end > next.length || edit.start > edit.end) {
        conflicts += 1;
        continue;
      }
      next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
      appliedCount += 1;
    }

    if (appliedCount > 0 && next !== original) {
      updatedTexts.set(filePath, next);
    }

    appliedTotal += appliedCount;
    skippedTotal += fileSkipped;
    conflictTotal += conflicts;
    fileResults.push({ filePath, applied: appliedCount, skipped: fileSkipped, conflicts });
  }

  return {
    result: { files: fileResults, applied: appliedTotal, skipped: skippedTotal, conflicts: conflictTotal },
    updatedTexts,
  };
}
