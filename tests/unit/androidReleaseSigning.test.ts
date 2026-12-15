const { applyReleaseSigning } = require('../../plugins/withAndroidReleaseSigning');

const template = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.debug
        }
    }
}

// @generated begin other-plugin - expo prebuild (DO NOT MODIFY)
apply plugin: 'com.google.gms.google-services'
// @generated end other-plugin
`;

it('adds release signing from keystore.properties after the android block', () => {
  const result = applyReleaseSigning(template);
  expect(result.indexOf('daily-english-release-signing')).toBeGreaterThan(result.indexOf('buildTypes'));
  expect(result).toContain('rootProject.file("../keystore.properties")');
  expect(result).toContain('signingConfig signingConfigs.release');
  // A release build without a keystore must fail instead of shipping a debug-signed bundle.
  expect(result).toContain('throw new GradleException');
});

it('survives repeated prebuilds and keeps other plugins’ generated blocks (R-128)', () => {
  const once = applyReleaseSigning(template);
  expect(applyReleaseSigning(once)).toBe(once);
  expect(once).toContain("apply plugin: 'com.google.gms.google-services'");
  expect(once.match(/daily-english-release-signing - expo prebuild/g)).toHaveLength(1);
});

it('never writes credentials into build.gradle', () => {
  const result = applyReleaseSigning(template);
  expect(result).not.toMatch(/storePassword\s+["']/);
  expect(result).not.toMatch(/keyPassword\s+["']/);
});
