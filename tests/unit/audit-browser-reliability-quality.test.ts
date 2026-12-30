import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from '@guchho/test';

import { runAudit } from '../../src/audit/engine/auditor.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function createTempDir(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-audit-brq-'));
  tempDirs.push(directory);
  return directory;
}

function auditSource(relativePath: string, source: string, options?: { manifest?: Record<string, unknown>; manifestVersion?: 2 | 3; categories?: readonly ('security' | 'browser-extension' | 'quality' | 'performance' | 'reliability' | 'parse')[] }) {
  const root = createTempDir();
  const filePath = path.join(root, relativePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, source);
  return runAudit({
    cwd: root,
    root,
    ...(options?.manifest === undefined ? {} : { manifest: options.manifest }),
    ...(options?.manifestVersion === undefined ? {} : { manifestVersion: options.manifestVersion }),
    ...(options?.categories === undefined ? {} : { categories: options.categories }),
  });
}

function ids(result: ReturnType<typeof runAudit>): string[] {
  return result.report.diagnostics.filter((d) => !d.suppressed).map((d) => d.ruleId);
}

describe('audit browser-extension rules', () => {
  it('reports manifest permission/csp/connectable issues', () => {
    const result = auditSource('src/a.js', 'export const x = 1;', {
      manifest: {
        manifest_version: 3,
        permissions: ['debugger', 'storage'],
        host_permissions: ['<all_urls>'],
        content_scripts: [{ matches: ['*://*/*'], js: ['content.js'] }],
        externally_connectable: { matches: ['*://*/*'] },
        content_security_policy: { extension_pages: "script-src 'self' 'unsafe-eval'; object-src 'self'" },
      },
      manifestVersion: 3,
      categories: ['browser-extension'],
    });
    const got = ids(result);
    expect(got).toContain('no-excessive-permissions');
    expect(got).toContain('no-all-urls');
    expect(got).toContain('no-broad-content-script-matches');
    expect(got).toContain('no-unsafe-externally-connectable');
    expect(got).toContain('no-unsafe-csp');
  });

  it('does not flag scoped manifest', () => {
    const result = auditSource('src/a.js', 'export const x = 1;', {
      manifest: {
        manifest_version: 3,
        permissions: ['storage'],
        host_permissions: ['https://example.com/*'],
        content_scripts: [{ matches: ['https://example.com/*'], js: ['content.js'] }],
      },
      manifestVersion: 3,
      categories: ['browser-extension'],
    });
    const got = ids(result);
    expect(got).not.toContain('no-excessive-permissions');
    expect(got).not.toContain('no-all-urls');
    expect(got).not.toContain('no-unsafe-externally-connectable');
  });

  it('detects unvalidated message handlers and privileged actions', () => {
    const result = auditSource('src/bg.js', `
      chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        chrome.tabs.remove(msg.tabId);
      });
    `, { categories: ['browser-extension'] });
    const got = ids(result);
    expect(got).toContain('no-unvalidated-message-sender');
    expect(got).toContain('no-unvalidated-message-payload');
    expect(got).toContain('no-privileged-message-handler');
  });

  it('allows validated sender in message handler', () => {
    const result = auditSource('src/bg.js', `
      chrome.runtime.onMessage.addListener((msg, sender) => {
        if (sender.id !== chrome.runtime.id) return;
        if (typeof msg.type !== 'string') return;
        chrome.storage.local.set({ ok: true });
      });
    `, { categories: ['browser-extension'] });
    const got = ids(result);
    expect(got).not.toContain('no-unvalidated-message-sender');
    expect(got).not.toContain('no-privileged-message-handler');
  });

  it('detects MAIN world injection', () => {
    const result = auditSource('src/bg.js', `
      chrome.scripting.executeScript({ target: { tabId: 1 }, world: "MAIN", func: () => {} });
    `, { categories: ['browser-extension'] });
    expect(ids(result)).toContain('no-unsafe-main-world-injection');
  });
});

describe('audit reliability/quality/performance rules', () => {
  it('detects reliability issues', () => {
    const result = auditSource('src/a.js', `
      try { doThing(); } catch (e) {}
      function f(){ return 1; console.log('x'); }
      if (true) { run(); }
      const x = 1; const x = 2;
      setInterval(() => tick(), 1000);
      window.addEventListener('message', handler);
    `, { categories: ['reliability'] });
    const got = ids(result);
    expect(got).toContain('no-empty-catch');
    expect(got).toContain('no-unreachable-code');
    expect(got).toContain('no-constant-condition');
    expect(got).toContain('no-duplicate-declaration');
    expect(got).toContain('no-missing-timer-cleanup');
    expect(got).toContain('no-missing-listener-cleanup');
  });

  it('detects unused import/variable and deprecated api', () => {
    const result = auditSource('src/a.js', `
      import { unusedThing } from './x.js';
      const unused = 1;
      const used = 2;
      console.log(used);
      document.execCommand('copy');
    `, { categories: ['quality'] });
    const got = ids(result);
    expect(got).toContain('no-unused-import');
    expect(got).toContain('no-unused-variable');
    expect(got).toContain('no-deprecated-api');
    // no-debug-console is off by default
    expect(got).not.toContain('no-debug-console');
  });

  it('detects expensive work in loop (heuristic)', () => {
    const result = auditSource('src/a.js', `
      for (const item of items) { JSON.parse(item); }
    `, { categories: ['performance'] });
    const got = ids(result);
    expect(got).toContain('no-expensive-work-in-loop');
  });
});
