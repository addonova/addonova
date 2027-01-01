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

  const ruleDiagnostics = (result: ReturnType<typeof runAudit>, ruleId: string) =>
    result.report.diagnostics.filter((d) => !d.suppressed && d.ruleId === ruleId);

  it('does not flag $-prefixed variables used directly or inside callbacks', () => {
    const result = auditSource('src/popup.js', `
const $ = (selector) => document.querySelector(selector);
function setup() {
  const run = (fn) => fn();
  run(() => $('#volume'));
}
    `, { categories: ['quality'] });
    expect(ruleDiagnostics(result, 'no-unused-variable')).toEqual([]);
  });

  it('reports genuinely unused $-prefixed variables at the declaration identifier', () => {
    const result = auditSource('src/popup.js', `const $ = (selector) => selector;\n`, {
      categories: ['quality'],
    });
    const warnings = ruleDiagnostics(result, 'no-unused-variable');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      ruleId: 'no-unused-variable',
      line: 1,
      column: 7,
      message: 'Variable "$" is declared but never used.',
      confidence: 'low',
    });
  });

  it('resolves closures, nested blocks, and shadowing without cross-scope false usage', () => {
    const result = auditSource('src/scope.js', `
const outer = 1;
const unused = 3;
function register(fn) { fn(); }
register(() => {
  const inner = outer;
  console.log(inner);
});
function shadow() {
  const outer = 2;
  return outer;
}
{
  const unused = 4;
  console.log(unused);
}
    `, { categories: ['quality'] });
    const warnings = ruleDiagnostics(result, 'no-unused-variable');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      line: 3,
      column: 7,
      message: 'Variable "unused" is declared but never used.',
    });
  });

  it('reports unused variables in nested function scopes', () => {
    const result = auditSource('src/nested.js', `
function f() {
  const localUnused = 1;
  return 2;
}
f();
    `, { categories: ['quality'] });
    const warnings = ruleDiagnostics(result, 'no-unused-variable');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      line: 3,
      column: 9,
      message: 'Variable "localUnused" is declared but never used.',
    });
  });

  it('tracks imports across aliases, namespaces, exports, $-prefixed names, and type-only specifiers', () => {
    const result = auditSource('src/imports.js', `
import $, { alpha as beta, type OnlyType } from './lib.js';
import * as ns from './ns.js';
import { unusedThing } from './unused.js';
export { beta };
console.log($('#x'), ns.value);
    `, { categories: ['quality'] });
    const warnings = ruleDiagnostics(result, 'no-unused-import');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      line: 4,
      column: 10,
      message: 'Imported "unusedThing" is never used.',
    });
    expect(ruleDiagnostics(result, 'no-unused-variable')).toEqual([]);
  });

  it('reports unused destructured bindings at their local name without counting property names', () => {
    const result = auditSource('src/destructuring.js', `
const { keep, skip: alias = fallback, [computed]: keyed, ...rest } = source;
console.log(keep, alias, keyed, rest, fallback, computed);
const { unusedProp: unusedLocal } = source;
    `, { categories: ['quality'] });
    const warnings = ruleDiagnostics(result, 'no-unused-variable');
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      line: 4,
      column: 21,
      message: 'Variable "unusedLocal" is declared but never used.',
    });
  });

  it('detects expensive work in loop (heuristic)', () => {
    const result = auditSource('src/a.js', `
      for (const item of items) { JSON.parse(item); }
    `, { categories: ['performance'] });
    const got = ids(result);
    expect(got).toContain('no-expensive-work-in-loop');
  });

  const timerWarnings = (result: ReturnType<typeof runAudit>) =>
    result.report.diagnostics.filter((d) => d.ruleId === 'no-missing-timer-cleanup');

  it('does not report missing timer cleanup for import-only files', () => {
    const sources = [
      'import { action, runtime, storage } from "@addonova/browser";\nexport const apis = [action, runtime, storage];',
      'import { browser } from "@addonova/browser";',
      'import "@addonova/browser";',
      'import browser from "@addonova/browser";\nimport type { Browser } from "@addonova/browser";',
      'import * as browser from "@addonova/browser";',
    ];
    for (const source of sources) {
      const result = auditSource('src/entry.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result)).toEqual([]);
    }
  });

  it('does not report missing timer cleanup for timer API imports without invocation', () => {
    const sources = [
      'import { setTimeout, setInterval, clearTimeout, clearInterval } from "node:timers";\nexport { setTimeout };',
      'import { setTimeout as delay, clearTimeout as cancel } from "timers";\nconst refs = [delay, cancel];',
      'import * as timers from "node:timers";\nconsole.log(timers);',
      'import { setTimeout } from "@addonova/browser";\nconst handle = setTimeout;',
    ];
    for (const source of sources) {
      const result = auditSource('src/imports.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result)).toEqual([]);
    }
  });

  it('reports genuine setTimeout without cleanup with unchanged diagnostic metadata', () => {
    const result = auditSource(
      'src/timeout.ts',
      'setTimeout(() => tick(), 1000);',
      { categories: ['reliability'] },
    );
    const warnings = timerWarnings(result);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toMatchObject({
      ruleId: 'no-missing-timer-cleanup',
      severity: 'warning',
      confidence: 'low',
      line: 1,
      column: 1,
      message: 'Timer scheduled but no clearInterval/clearTimeout found in this file.',
      recommendation: 'Clear timers on teardown to avoid leaks.',
    });
  });

  it('reports genuine setInterval without cleanup and supported timer scheduling aliases', () => {
    const sources = [
      'setInterval(() => tick(), 1000);',
      'window.setTimeout(tick, 1000);',
      'globalThis.setInterval(tick, 1000);',
      'self.setInterval(tick, 1000);',
      'window["setTimeout"](tick, 1000);',
      'import { setTimeout as delay } from "node:timers";\ndelay(tick, 50);',
      'import { setInterval as repeat } from "timers";\nrepeat(tick, 50);',
      'import * as timers from "timers";\ntimers.setInterval(tick, 50);',
    ];
    for (const source of sources) {
      const result = auditSource('src/timers.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result).length).toBe(1);
    }
  });

  it('does not report timers with appropriate cleanup or cleanup aliases', () => {
    const sources = [
      'const id = setTimeout(tick, 100); clearTimeout(id);',
      'const id = setInterval(tick, 100); clearInterval(id);',
      'const id = window.setTimeout(tick, 100); window.clearTimeout(id);',
      'const id = globalThis.setInterval(tick, 100); globalThis.clearInterval(id);',
      'const id = self.setTimeout(tick, 100); self.clearTimeout(id);',
      'const id = window["setInterval"](tick, 100); window["clearInterval"](id);',
      'import { setTimeout as delay, clearTimeout as cancel } from "node:timers";\nconst id = delay(tick, 100);\ncancel(id);',
      'import * as timers from "timers";\nconst id = timers.setInterval(tick, 100);\ntimers.clearInterval(id);',
    ];
    for (const source of sources) {
      const result = auditSource('src/cleanup.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result)).toEqual([]);
    }
  });

  it('does not report one-shot Promise delay timers without cleanup', () => {
    const sources = [
      'await new Promise((resolve) => setTimeout(resolve, 50));',
      'function sleep(ms) { return new Promise((done) => setTimeout(done, ms)); }',
      'await new Promise((resolve) => setTimeout(() => resolve(), 50));',
      'await new Promise((resolve) => window.setTimeout(resolve, 50));',
    ];
    for (const source of sources) {
      const result = auditSource('src/entrypoints/background.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result)).toEqual([]);
    }
  });

  it('still reports genuine timers alongside Promise delays', () => {
    const sources = [
      'await new Promise((resolve) => setTimeout(resolve, 50));\nsetInterval(() => tick(), 1000);',
      'await new Promise((resolve) => setTimeout(resolve, 50));\nconst id = setTimeout(tick, 1000);',
      'function sleep(ms) { return new Promise((resolve) => setInterval(resolve, ms)); }',
    ];
    for (const source of sources) {
      const result = auditSource('src/entrypoints/background.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result).length).toBe(1);
    }
  });

  it('does not report unrelated timer references, methods, strings, or non-timer APIs', () => {
    const sources = [
      'chrome.alarms.create("sync", { periodInMinutes: 5 });\nrequestAnimationFrame(step);',
      'scheduler.setTimeout(tick, 100);\nqueue.setInterval(tick, 100);',
      'const label = "setTimeout(() => {}, 100)";\n// setInterval(tick, 100)\nconst fn = clearTimeout;',
      'clearTimeout(existingId);\nclearInterval(otherId);',
    ];
    for (const source of sources) {
      const result = auditSource('src/unrelated.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(timerWarnings(result)).toEqual([]);
    }
  });

  const listenerWarnings = (result: ReturnType<typeof runAudit>) =>
    result.report.diagnostics.filter((d) => d.ruleId === 'no-missing-listener-cleanup');

  it('does not report persistent MV3 background extension listener subscriptions', () => {
    const sources = [
      `chrome.runtime.onInstalled.addListener(() => {});
chrome.tabs.onRemoved.addListener(() => {});
runtime.onMessage.addListener(() => { return true; });`,
      `import { runtime, tabs } from '@addonova/browser';
export default defineBackground(() => {
  runtime.onMessage.addListener((msg) => { console.log(msg); });
  tabs.onRemoved.addListener((id) => { console.log(id); });
  registerSync();
});
function registerSync() {
  runtime.onInstalled.addListener(() => {});
}`,
    ];
    for (const source of sources) {
      const result = auditSource('src/entrypoints/background.ts', source, { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(listenerWarnings(result)).toEqual([]);
    }
  });

  it('reports dynamic addListener registrations without cleanup', () => {
    const sources = [
      ['src/entrypoints/background.ts', `function setup() {
  for (const event of events) { event.addListener(handler); }
}`],
      ['src/popup.js', `function setup() { chrome.runtime.onMessage.addListener(handler); }`],
      ['src/content.js', `const init = () => { browser.tabs.onUpdated.addListener(handler); };`],
      ['src/options.js', `chrome.runtime.onMessage.addListener(handler);`],
    ];
    for (const [file, source] of sources) {
      const result = auditSource(file ?? 'src/a.js', source ?? '', { categories: ['reliability'] });
      expect(ids(result)).not.toContain('parse-error');
      expect(listenerWarnings(result).length).toBe(1);
      expect(listenerWarnings(result)[0]).toMatchObject({
        ruleId: 'no-missing-listener-cleanup',
        severity: 'warning',
        confidence: 'low',
        line: 1,
        column: 1,
      });
    }
  });

  it('still reports DOM addEventListener without cleanup', () => {
    const result = auditSource('src/popup.js', `window.addEventListener('message', handler);`, { categories: ['reliability'] });
    expect(listenerWarnings(result).length).toBe(1);
  });

  it('does not report when matching listener removal exists', () => {
    const sources = [
      `window.addEventListener('message', handler);\nwindow.removeEventListener('message', handler);`,
      `chrome.runtime.onMessage.addListener(handler);\nchrome.runtime.onMessage.removeListener(handler);`,
      `function setup(){ window.addEventListener('x', h); }\nfunction teardown(){ window.removeEventListener('x', h); }`,
    ];
    for (const source of sources) {
      const result = auditSource('src/a.js', source, { categories: ['reliability'] });
      expect(listenerWarnings(result)).toEqual([]);
    }
  });
});
