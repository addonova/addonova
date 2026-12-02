import { describe, expect, it } from '@guchho/test';

import { buildManifest } from '../../src/browser/manifest.ts';
import type {
  ResolvedBrowser,
  ResolvedEntrypoint,
} from '../../src/core/config.ts';
import {
  normalizeManifestVersion,
  toManifestDefaults,
} from '../../src/core/package.ts';

describe('manifest features', () => {
  it('converts MV3 fields to MV2 when enabled', () => {
    const browser: ResolvedBrowser = {
      target: 'chrome',
      manifestVersion: 2,
      manifestOverrides: {},
    };
    const built = buildManifest(
      {
        name: 'Conversion',
        version: '1.0.0',
        action: { default_title: 'Action' },
        permissions: ['storage'],
        host_permissions: ['https://example.com/*'],
        background: { service_worker: 'background.js' },
        web_accessible_resources: [
          { resources: ['assets/logo.svg'], matches: ['<all_urls>'] },
        ],
      },
      browser,
      { convertManifest: true },
    );

    expect(built.manifest).toMatchObject({
      browser_action: { default_title: 'Action' },
      permissions: ['storage', 'https://example.com/*'],
      background: { scripts: ['background.js'] },
      web_accessible_resources: ['assets/logo.svg'],
    });
    expect(built.manifest.action).toBe(undefined);
    expect(built.manifest.host_permissions).toBe(undefined);
    expect(
      built.diagnostics.filter(
        (diagnostic) => diagnostic.code === 'ADDONOVA_MANIFEST_CONVERTED',
      ),
    ).toHaveLength(4);
  });

  it('converts side_panel to sidebar_action for Firefox', () => {
    for (const manifestVersion of [2, 3] as const) {
      const built = buildManifest(
        {
          name: 'Sidebar',
          version: '1.0.0',
          side_panel: {
            default_path: 'sidepanel.html',
            default_title: 'Sidebar',
          },
        },
        createBrowser('firefox', manifestVersion),
        { convertManifest: true },
      );

      expect(built.manifest.side_panel).toBe(undefined);
      expect(built.manifest.sidebar_action).toEqual({
        default_panel: 'sidepanel.html',
        default_title: 'Sidebar',
      });
    }
  });

  it('preserves side_panel for Chromium targets', () => {
    const built = buildManifest(
      {
        name: 'Sidebar',
        version: '1.0.0',
        side_panel: { default_path: 'sidepanel.html' },
      },
      createBrowser('chrome', 3),
      { convertManifest: true },
    );

    expect(built.manifest.sidebar_action).toBe(undefined);
    expect(built.manifest.side_panel).toEqual({
      default_path: 'sidepanel.html',
    });
  });

  it('preserves fields when conversion is disabled', () => {
    const browser: ResolvedBrowser = {
      target: 'chrome',
      manifestVersion: 2,
      manifestOverrides: {},
    };
    const built = buildManifest(
      {
        name: 'No conversion',
        version: '1.0.0',
        action: { default_title: 'Action' },
        host_permissions: ['https://example.com/*'],
        background: { service_worker: 'background.js' },
      },
      browser,
      { convertManifest: false },
    );

    expect(built.manifest).toMatchObject({
      action: { default_title: 'Action' },
      host_permissions: ['https://example.com/*'],
      background: { service_worker: 'background.js' },
    });
    expect(
      built.diagnostics.some(
        (diagnostic) => diagnostic.code === 'ADDONOVA_MANIFEST_CONVERTED',
      ),
    ).toBe(false);
  });

  it('resolves manifest functions with context and package defaults', () => {
    const browser: ResolvedBrowser = {
      target: 'firefox',
      manifestVersion: 2,
      manifestOverrides: { description: 'override' },
    };
    const built = buildManifest(
      (context) => ({
        version: '3.1.4',
        description: `${context.browser}|${context.manifestVersion}|${context.mode}|${context.command}`,
      }),
      browser,
      {
        defaults: {
          name: 'package-name',
          version: '1.0.0',
        },
        mode: 'development',
        command: 'dev',
      },
    );

    expect(built.manifest).toMatchObject({
      name: 'package-name',
      version: '3.1.4',
      description: 'override',
      manifest_version: 2,
    });
  });

  it('normalizes package versions and prerelease names', () => {
    expect(normalizeManifestVersion('1.2.3-beta.1')).toEqual({
      version: '1.2.3',
      versionName: '1.2.3-beta.1',
    });
    expect(normalizeManifestVersion('2')).toEqual({ version: '2' });
    expect(normalizeManifestVersion('not-a-version')).toEqual({
      version: '0.0.0',
      versionName: 'not-a-version',
    });
    expect(
      toManifestDefaults({ name: 'demo', version: '4.5.6-rc.2' }),
    ).toEqual({
      name: 'demo',
      version: '4.5.6',
      versionName: '4.5.6-rc.2',
    });
  });
});

describe('background entrypoint generation', () => {
  it('uses background scripts for Firefox MV3', () => {
    const built = buildBackground('firefox', 3);

    expect(built.manifest.background).toEqual({
      scripts: ['background.js'],
    });
    expect(backgroundDiagnostics(built)).toEqual([]);
  });

  it('adds type module to Firefox MV3 when requested', () => {
    const built = buildBackground('firefox', 3, 'module');

    expect(built.manifest.background).toEqual({
      scripts: ['background.js'],
      type: 'module',
    });
  });

  it('uses a service worker for Chromium-family MV3 targets', () => {
    for (const target of [
      'chrome',
      'chromium',
      'edge',
      'opera',
      'naver',
    ] as const) {
      const built = buildBackground(target, 3);

      expect(built.manifest.background).toEqual({
        service_worker: 'background.js',
      });
      expect(backgroundDiagnostics(built)).toEqual([]);
    }
  });

  it('adds type module to Chromium-family MV3 when requested', () => {
    for (const target of [
      'chrome',
      'chromium',
      'edge',
      'opera',
      'naver',
    ] as const) {
      expect(buildBackground(target, 3, 'module').manifest.background).toEqual({
        service_worker: 'background.js',
        type: 'module',
      });
    }
  });

  it('uses background scripts for MV2 targets', () => {
    for (const target of ['chrome', 'edge', 'firefox'] as const) {
      expect(buildBackground(target, 2).manifest.background).toEqual({
        scripts: ['background.js'],
      });
    }
  });

  it('ignores type module for MV2 targets', () => {
    for (const target of ['chrome', 'edge', 'firefox'] as const) {
      expect(buildBackground(target, 2, 'module').manifest.background).toEqual({
        scripts: ['background.js'],
      });
    }
  });

  it('preserves an authored background field', () => {
    const built = buildManifest(
      {
        name: 'Authored',
        version: '1.0.0',
        background: { service_worker: 'custom.js' },
      },
      createBrowser('firefox', 3),
      { entrypoints: [backgroundEntrypoint()] },
    );

    expect(built.manifest.background).toEqual({
      service_worker: 'custom.js',
    });
  });
});

function buildBackground(
  target: ResolvedBrowser['target'],
  manifestVersion: ResolvedBrowser['manifestVersion'],
  type?: string,
) {
  return buildManifest(
    { name: 'Background', version: '1.0.0' },
    createBrowser(target, manifestVersion),
    { entrypoints: [backgroundEntrypoint(type)] },
  );
}

function createBrowser(
  target: ResolvedBrowser['target'],
  manifestVersion: ResolvedBrowser['manifestVersion'],
): ResolvedBrowser {
  return { target, manifestVersion, manifestOverrides: {} };
}

function backgroundEntrypoint(type?: string): ResolvedEntrypoint {
  return {
    name: 'background',
    input: '/project/src/background.ts',
    kind: 'script',
    ...(type === undefined ? {} : { manifestOptions: { type } }),
  };
}

function backgroundDiagnostics(
  built: ReturnType<typeof buildManifest>,
): string[] {
  return built.diagnostics
    .filter(
      (diagnostic) =>
        diagnostic.code === 'ADDONOVA_MANIFEST_BACKGROUND_VERSION',
    )
    .map((diagnostic) => diagnostic.code);
}
