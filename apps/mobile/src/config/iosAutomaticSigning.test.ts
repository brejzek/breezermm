import { describe, expect, it } from 'vitest';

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

describe('iOS prebuild automatic signing', () => {
  it('configures a fresh app template in both configurations without changing the team or extensions', () => {
    const { project, settings } = fixture();
    applyAutomaticSigning(project);
    expect(settings.debug.buildSettings).toEqual({ CODE_SIGN_STYLE: 'Automatic', DEVELOPMENT_TEAM: 'TESTTEAM01' });
    expect(settings.release.buildSettings.CODE_SIGN_STYLE).toBe('Automatic');
    expect(settings.extension.buildSettings.CODE_SIGN_STYLE).toBe('Manual');
    applyAutomaticSigning(project);
    expect(settings.release.buildSettings.CODE_SIGN_STYLE).toBe('Automatic');
  });

  it('fails if a template change removes the app target or configurations', () => {
    const { project, targets } = fixture();
    targets.app.buildConfigurationList = 'missing';
    expect(() => applyAutomaticSigning(project)).toThrow(/configurations are missing/);
    delete (targets as Partial<typeof targets>).app;
    expect(() => applyAutomaticSigning(project)).toThrow(/No iOS application target/);
  });
});
