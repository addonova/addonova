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
  const directory = mkdtempSync(path.join(tmpdir(), 'addonova-audit-sec-'));
  tempDirs.push(directory);
  return directory;
}

function auditSource(
  relativePath: string,
  source: string,
  options?: { readonly categories?: readonly ('security' | 'browser-extension' | 'quality' | 'performance' | 'reliability' | 'parse')[] },
) {
  const root = createTempDir();
  const filePath = path.join(root, relativePath);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, source);
  return runAudit({
    cwd: root,
    root,
    ...(options?.categories === undefined ? {} : { categories: options.categories }),
  });
}

function ruleIds(report: ReturnType<typeof auditSource>['report']): string[] {
  return report.diagnostics
    .filter((diagnostic) => !diagnostic.suppressed)
    .map((diagnostic) => diagnostic.ruleId);
}

describe('audit security rules', () => {
  it('detects dynamic code execution', () => {
    const report = auditSource(
      'src/a.js',
      [
        'eval("1+1");',
        'new Function("return 1");',
        'setTimeout("alert(1)", 10);',
        'setInterval("tick()", 10);',
      ].join('\n'),
    ).report;
    const ids = ruleIds(report);
    expect(ids).toContain('no-eval');
    expect(ids).toContain('no-new-function');
    expect(ids.filter((id) => id === 'no-string-timer').length).toBe(2);
  });

  it('allows safe timer callbacks and non-code Function usage patterns', () => {
    const report = auditSource(
      'src/a.js',
      ['setTimeout(() => run(), 10);', 'setInterval(handler, 10);'].join('\n'),
    ).report;
    expect(ruleIds(report)).not.toContain('no-string-timer');
    expect(ruleIds(report)).not.toContain('no-eval');
  });

  it('detects unsafe DOM injection sinks and tainted flow', () => {
    const report = auditSource(
      'src/content.js',
      [
        'const q = location.search;',
        'el.innerHTML = q;',
        'el.outerHTML = event.data;',
        'el.insertAdjacentHTML("beforeend", location.hash);',
        'document.write("<p>x</p>");',
        'const s = document.createElement("script");',
        's.src = location.href;',
      ].join('\n'),
    ).report;
    const ids = ruleIds(report);
    expect(ids).toContain('no-unsafe-innerhtml');
    expect(ids).toContain('no-unsafe-outerhtml');
    expect(ids).toContain('no-unsafe-insert-adjacent-html');
    expect(ids).toContain('no-document-write');
    expect(ids).toContain('no-unsafe-script-injection');
  });

  it('does not flag static/sanitized DOM assignments', () => {
    const report = auditSource(
      'src/content.js',
      [
        'const safe = "<b>ok</b>";',
        'el.innerHTML = safe;',
        'el.innerHTML = DOMPurify.sanitize(userInput);',
        'el.textContent = location.search;',
      ].join('\n'),
    ).report;
    const ids = ruleIds(report);
    expect(ids).not.toContain('no-unsafe-innerhtml');
    expect(ids).not.toContain('no-unsafe-outerhtml');
  });

  it('detects hardcoded secrets and private keys but ignores placeholders and tests', () => {
    const bad = auditSource(
      'src/config.js',
      [
        'const token = "ghp_abcdefghijklmnopqrstuvwxyz1234567890";',
        'const apiKey = "A1b2C3d4E5f6G7h8I9j0K1l2";',
        'const pem = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";',
      ].join('\n'),
    ).report;
    expect(ruleIds(bad)).toContain('no-hardcoded-secrets');
    expect(ruleIds(bad)).toContain('no-hardcoded-private-keys');

    const ok = auditSource(
      'src/config.js',
      [
        'const token = "YOUR_TOKEN_HERE";',
        'const apiKey = process.env.API_KEY;',
        'const password = "changeme";',
      ].join('\n'),
    ).report;
    expect(ruleIds(ok)).not.toContain('no-hardcoded-secrets');

    const testFile = auditSource(
      'tests/config.test.js',
      'const token = "ghp_abcdefghijklmnopqrstuvwxyz1234567890";',
    ).report;
    expect(ruleIds(testFile)).not.toContain('no-hardcoded-secrets');
  });

  it('detects weak crypto, insecure random for sensitive values, and sensitive logging', () => {
    const report = auditSource(
      'src/crypto.js',
      [
        'crypto.createHash("md5");',
        'crypto.subtle.digest("SHA-1", data);',
        'const token = Math.random().toString(16);',
        'console.log(password);',
        'console.info("ok");',
      ].join('\n'),
    ).report;
    const ids = ruleIds(report);
    expect(ids).toContain('no-weak-crypto');
    expect(ids).toContain('no-insecure-random');
    expect(ids).toContain('no-sensitive-data-logging');
  });

  it('does not flag Math.random() for non-sensitive values', () => {
    const report = auditSource('src/ui.js', 'const jitter = Math.random();').report;
    expect(ruleIds(report)).not.toContain('no-insecure-random');
  });

  it('detects unsafe URL schemes, insecure http, and wildcard postMessage', () => {
    const report = auditSource(
      'src/url.js',
      [
        'location.href = "javascript:alert(1)";',
        'const api = "http://example.com/api";',
        'window.postMessage(payload, "*");',
      ].join('\n'),
    ).report;
    const ids = ruleIds(report);
    expect(ids).toContain('no-unsafe-url-scheme');
    expect(ids).toContain('no-insecure-http');
    expect(ids).toContain('no-unsafe-postmessage');
  });

  it('allows localhost http and explicit postMessage origins', () => {
    const report = auditSource(
      'src/url.js',
      [
        'const local = "http://localhost:3000/api";',
        'window.postMessage(payload, "https://example.com");',
      ].join('\n'),
    ).report;
    expect(ruleIds(report)).not.toContain('no-insecure-http');
    expect(ruleIds(report)).not.toContain('no-unsafe-postmessage');
  });
});
