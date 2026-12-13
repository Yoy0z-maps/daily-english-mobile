const { migrateAppDelegate, sceneManifest } = require('../../plugins/withSceneLifecycle');
const source = `class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?
  func start() {
#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: launchOptions)
#endif
  }
  // Existing authentication handlers must survive.
  func applicationOpenURL() {}
}`;

it('moves React startup into a window scene and preserves callback handlers', () => {
  const result = migrateAppDelegate(source);
  expect(result).not.toContain('UIScreen.main.bounds');
  expect(result.match(/factory.startReactNative/g)).toHaveLength(1);
  expect(result).toContain('UIWindow(windowScene: windowScene)');
  expect(result).toContain('reactLaunchOptions = launchOptions');
  expect(result).toContain('UIApplication.LaunchOptionsKey.userActivityType.rawValue: activity.activityType');
  expect(result).toContain('func applicationOpenURL()');
  expect(result).toContain('openURLContexts: connectionOptions.urlContexts');
  expect(result).toContain('applicationDidBecomeActive(UIApplication.shared)');
  expect(migrateAppDelegate(result)).toBe(result);
});
it('keeps launch code other plugins generated next to the React start call', () => {
  const firebase = [
    '// @generated begin @react-native-firebase/app-didFinishLaunchingWithOptions - expo prebuild (DO NOT MODIFY) sync-abc',
    'FirebaseApp.configure()',
    '// @generated end @react-native-firebase/app-didFinishLaunchingWithOptions',
  ].join('\n');
  const withFirebase = source.replace('    factory.startReactNative', `${firebase}\n    factory.startReactNative`);
  const result = migrateAppDelegate(withFirebase);
  const launch = result.slice(0, result.indexOf('// daily-english: scene lifecycle'));
  expect(launch.indexOf('FirebaseApp.configure()')).toBeGreaterThan(-1);
  expect(launch.indexOf('FirebaseApp.configure()')).toBeLessThan(launch.indexOf('reactLaunchOptions = launchOptions'));
  expect(result.match(/FirebaseApp.configure\(\)/g)).toHaveLength(1);
  expect(migrateAppDelegate(result)).toBe(result);

  // A rerun on an already migrated file where the Firebase plugin found the scene's start call.
  const unconfigured = migrateAppDelegate(source);
  const lateInsert = unconfigured.replace('    factory.startReactNative(withModuleName', `${firebase}\n    factory.startReactNative(withModuleName`);
  const repaired = migrateAppDelegate(lateInsert);
  expect(repaired.match(/FirebaseApp.configure\(\)/g)).toHaveLength(1);
  expect(repaired.indexOf('FirebaseApp.configure()')).toBeLessThan(repaired.indexOf('// daily-english: scene lifecycle'));
});
it('registers a single-window scene delegate', () => {
  const manifest = sceneManifest();
  expect(manifest.UIApplicationSupportsMultipleScenes).toBe(false);
  expect(manifest.UISceneConfigurations.UIWindowSceneSessionRoleApplication[0].UISceneDelegateClassName)
    .toBe('$(PRODUCT_MODULE_NAME).SceneDelegate');
});
it('fails clearly if the Expo template changes', () => {
  expect(() => migrateAppDelegate('unknown')).toThrow('Unsupported AppDelegate');
});
