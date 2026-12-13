const fs = require('fs');
const path = require('path');
const { withAppDelegate, withInfoPlist } = require('@expo/config-plugins');
const marker = '// daily-english: scene lifecycle';
const launchAnchor = '    reactLaunchOptions = launchOptions';
const generatedBlock = /^[ \t]*\/\/ @generated begin ([^\n]*?) - [^\n]*\n[\s\S]*?^[ \t]*\/\/ @generated end[^\n]*$/gm;

// Other plugins insert launch code next to the React start call this plugin moves. The Firebase
// plugin runs as a dangerous mod, before this one, and puts FirebaseApp.configure() there; dropping
// it with the replaced block left Firebase unconfigured on iOS. Such blocks go back into launch.
function keepGeneratedBlocks(removed, kept) {
  const blocks = [...removed.matchAll(generatedBlock)]
    .filter((match) => !kept.includes(`// @generated begin ${match[1]} - `))
    .map((match) => match[0].split('\n').map((line) => `    ${line.trim()}`).join('\n'));
  if (blocks.length === 0) return kept;
  if (!kept.includes(launchAnchor)) throw new Error('Scene lifecycle launch anchor is missing.');
  return kept.replace(launchAnchor, `${blocks.join('\n')}\n${launchAnchor}`);
}

function migrateAppDelegate(source) {
  const scene = fs.readFileSync(path.join(__dirname, '../native/ios/SceneDelegate.swift'), 'utf8');
  if (source.includes(marker)) {
    const index = source.indexOf(marker);
    return keepGeneratedBlocks(source.slice(index), source.slice(0, index)) + `${marker}\n${scene}`;
  }
  const startup = /#if os\(iOS\) \|\| os\(tvOS\)\s+window = UIWindow\(frame: UIScreen.main.bounds\)[\s\S]*?#endif/;
  const match = source.match(startup);
  if (!match || !source.includes('var window: UIWindow?')) {
    throw new Error('Unsupported AppDelegate template for scene lifecycle migration.');
  }
  const migrated = source
    .replace('var window: UIWindow?', 'var window: UIWindow?\n  var reactLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?')
    .replace(startup, launchAnchor);
  return keepGeneratedBlocks(match[0], migrated) + `\n${marker}\n${scene}`;
}

function sceneManifest() {
  return {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: {
      UIWindowSceneSessionRoleApplication: [{
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate'
      }]
    }
  };
}

module.exports = (config) => {
  config = withInfoPlist(config, (result) => {
    result.modResults.UIApplicationSceneManifest = sceneManifest();
    return result;
  });
  return withAppDelegate(config, (result) => {
    if (result.modResults.language !== 'swift') throw new Error('Scene lifecycle requires Swift AppDelegate.');
    result.modResults.contents = migrateAppDelegate(result.modResults.contents);
    return result;
  });
};
module.exports.migrateAppDelegate = migrateAppDelegate;
module.exports.sceneManifest = sceneManifest;
