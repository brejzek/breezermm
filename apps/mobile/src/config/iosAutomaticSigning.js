const { withXcodeProject } = require('expo/config-plugins');
const { isAbsolute } = require('node:path');

function resolveNodeBinary() {
  const binary = (process.env.NODE_BINARY || '').trim() || process.execPath;
  if (!isAbsolute(binary) || /[\r\n]/.test(binary)) {
    throw new Error('NODE_BINARY must be an absolute path to the Node executable used for prebuild');
  }
  return binary;
}

// Scope signing to app targets, including a fresh prebuild template whose
// bundle identifier may not have been updated by Expo's other mods yet.
function applyAutomaticSigning(project) {
  const nodeBinary = resolveNodeBinary();
  const configurations = project.pbxXCBuildConfigurationSection();
  const lists = project.pbxXCConfigurationList();
  let appCount = 0;
  for (const target of Object.values(project.pbxNativeTargetSection())) {
    if (!target || String(target.productType).replace(/"/g, '') !== 'com.apple.product-type.application') continue;
    const list = lists[target.buildConfigurationList];
    if (!list || !list.buildConfigurations) throw new Error('iOS app build configurations are missing');
    for (const reference of list.buildConfigurations) {
      const entry = configurations[reference.value];
      if (!entry || !entry.buildSettings) throw new Error('iOS app build settings are missing');
      entry.buildSettings.CODE_SIGN_STYLE = 'Automatic';
      // Script phases execute independently: Sentry resolves its helper before
      // React Native can source .xcode.env. A target setting reaches every phase.
      // Resolve locally during prebuild; never commit a host-specific path here.
      entry.buildSettings.NODE_BINARY = JSON.stringify(nodeBinary);
    }
    appCount += 1;
  }
  if (!appCount) throw new Error('No iOS application target found for automatic signing');
  return project;
}

module.exports = function withIosAutomaticSigning(config) {
  return withXcodeProject(config, (mod) => {
    mod.modResults = applyAutomaticSigning(mod.modResults);
    return mod;
  });
};

module.exports.applyAutomaticSigning = applyAutomaticSigning;
