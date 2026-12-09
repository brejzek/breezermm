const { withXcodeProject } = require('expo/config-plugins');

// Scope signing to app targets, including a fresh prebuild template whose
// bundle identifier may not have been updated by Expo's other mods yet.
function applyAutomaticSigning(project) {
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
