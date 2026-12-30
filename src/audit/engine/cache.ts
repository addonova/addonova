import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { AuditDiagnostic } from '../types.ts';

interface CacheEntry {
  readonly key: string;
  readonly diagnostics: readonly AuditDiagnostic[];
}

interface CacheFile {
  readonly version: number;
  readonly entries: Record<string, CacheEntry>;
}

const CACHE_VERSION = 2;

export class AuditCache {
  private readonly filePath: string;
  private readonly data: CacheFile;
  private dirty = false;

  constructor(root: string) {
    const dir = path.join(root, 'node_modules', '.cache', 'addonova');
    this.filePath = path.join(dir, 'audit-cache.json');
    this.data = load(this.filePath);
  }

  get(key: string): readonly AuditDiagnostic[] | undefined {
    return this.data.entries[key]?.diagnostics;
  }

  set(key: string, diagnostics: readonly AuditDiagnostic[]): void {
    this.data.entries[key] = { key, diagnostics };
    this.dirty = true;
  }

  save(): void {
    if (!this.dirty) return;
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.data), 'utf8');
    this.dirty = false;
  }
}

function load(filePath: string): CacheFile {
  if (!existsSync(filePath)) {
    return { version: CACHE_VERSION, entries: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<CacheFile>;
    if (parsed.version !== CACHE_VERSION || typeof parsed.entries !== 'object' || parsed.entries === null) {
      return { version: CACHE_VERSION, entries: {} };
    }
    return { version: CACHE_VERSION, entries: parsed.entries as Record<string, CacheEntry> };
  } catch {
    return { version: CACHE_VERSION, entries: {} };
  }
}

export function hashAuditInputs(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(part);
    hash.update('\0');
  }
  return hash.digest('hex');
}
