import { afterEach, describe, expect, it, vi } from 'vitest';

const { applyAutomaticSigning } = require('./iosAutomaticSigning.js');

function fixture() {
  const settings = {
    debug: { buildSettings: { CODE_SIGN_STYLE: 'Manual', DEVELOPMENT_TEAM: 'TESTTEAM01' } },
    release: { buildSettings: { CODE_SIGN_STYLE: 'Manual' } },
    extension: { buildSettings: { CODE_SIGN_STYLE: 'Manual' } },
  };
  const targets = {
    app: { productType: '"com.apple.product-type.application"', buildConfigurationList: 'appList' },
    extension: { productType: '"com.apple.product-type.app-extension"', buildConfigurationList: 'extensionList' },
    app_comment: 'App',
  };
  return {
    settings,
    targets,
    project: {
      pbxXCBuildConfigurationSection: () => settings,
      pbxXCConfigurationList: () => ({ appList: { buildConfigurations: [{ value: 'debug' }, { value: 'release' }] } }),
      pbxNativeTargetSection: () => targets,
    },
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('iOS prebuild automatic signing', () => {
  it('configures a fresh app template in both configurations without changing the team or extensions', () => {
    const { project, settings } = fixture();
    vi.stubEnv('NODE_BINARY', '/opt/toolchain/node/bin/node');
    applyAutomaticSigning(project);
    expect(settings.debug.buildSettings).toEqual({ CODE_SIGN_STYLE: 'Automatic', DEVELOPMENT_TEAM: 'TESTTEAM01', NODE_BINARY: '"/opt/toolchain/node/bin/node"' });
    expect(settings.release.buildSettings).toMatchObject({ NODE_BINARY: '"/opt/toolchain/node/bin/node"' });
    expect(settings.extension.buildSettings).not.toHaveProperty('NODE_BINARY');
    expect(settings.release.buildSettings.CODE_SIGN_STYLE).toBe('Automatic');
    expect(settings.extension.buildSettings.CODE_SIGN_STYLE).toBe('Manual');
    applyAutomaticSigning(project);
    expect(settings.release.buildSettings.CODE_SIGN_STYLE).toBe('Automatic');
  });

  it('uses the prebuild Node runtime when no explicit path is configured', () => {
    vi.stubEnv('NODE_BINARY', '');
    const { project, settings } = fixture();
    applyAutomaticSigning(project);
    expect(settings.release.buildSettings).toHaveProperty('NODE_BINARY', JSON.stringify(process.execPath));
  });

  it('quotes paths with spaces and rejects relative paths or line injection', () => {
    const { project, settings } = fixture();
    vi.stubEnv('NODE_BINARY', '/opt/Apple Toolchain/bin/node');
    applyAutomaticSigning(project);
    expect(settings.release.buildSettings).toHaveProperty('NODE_BINARY', '"/opt/Apple Toolchain/bin/node"');
    vi.stubEnv('NODE_BINARY', 'node');
    expect(() => applyAutomaticSigning(project)).toThrow(/absolute path/);
    vi.stubEnv('NODE_BINARY', '/opt/node\nOTHER_SETTING=bad');
    expect(() => applyAutomaticSigning(project)).toThrow(/absolute path/);
  });

  it('fails if a template change removes the app target or configurations', () => {
    const { project, targets } = fixture();
    targets.app.buildConfigurationList = 'missing';
    expect(() => applyAutomaticSigning(project)).toThrow(/configurations are missing/);
    delete (targets as Partial<typeof targets>).app;
    expect(() => applyAutomaticSigning(project)).toThrow(/No iOS application target/);
  });
});
