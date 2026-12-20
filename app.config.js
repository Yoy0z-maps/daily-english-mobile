const APP_GROUP_IDENTIFIER = "group.com.dailyenglish.widget";
const IOS_BUNDLE_IDENTIFIER = "com.dailyenglish.sentences";
const WIDGET_BUNDLE_IDENTIFIER = `${IOS_BUNDLE_IDENTIFIER}.DailyEnglishWidget`;
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID ?? "GQM6B63P8T";
const fs = require("node:fs");
const FIREBASE_IOS_FILE = process.env.FIREBASE_IOS_CONFIG ?? "./GoogleService-Info.plist";
const FIREBASE_ANDROID_FILE = process.env.FIREBASE_ANDROID_CONFIG ?? "./google-services.json";
const HAS_FIREBASE_IOS = fs.existsSync(FIREBASE_IOS_FILE);
const HAS_FIREBASE_ANDROID = fs.existsSync(FIREBASE_ANDROID_FILE);
const ADMOB_ANDROID_APP_ID =
  process.env.ADMOB_ANDROID_APP_ID ?? "ca-app-pub-3780332868290454~6325666938";
const ADMOB_IOS_APP_ID =
  process.env.ADMOB_IOS_APP_ID ?? "ca-app-pub-3780332868290454~1675975485";
const GOOGLE_IOS_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
const GOOGLE_IOS_URL_SCHEME = GOOGLE_IOS_CLIENT_ID?.endsWith(
  ".apps.googleusercontent.com",
)
  ? `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.slice(
      0,
      -".apps.googleusercontent.com".length,
    )}`
  : null;
const GOOGLE_SIGN_IN_PLUGINS = GOOGLE_IOS_URL_SCHEME
  ? [
      [
        "react-native-nitro-google-signin",
        {
          iosUrlScheme: GOOGLE_IOS_URL_SCHEME,
        },
      ],
    ]
  : [];
const GOOGLE_SIGN_IN_EXTRA_IOS_PODS = GOOGLE_IOS_URL_SCHEME
  ? []
  : [
      { name: "AppCheckCore", modular_headers: true },
      { name: "GoogleUtilities", modular_headers: true },
      { name: "RecaptchaInterop", modular_headers: true },
    ];

// Keep this list aligned with Google's current iOS Mobile Ads quick-start guide.
const ADMOB_SK_AD_NETWORK_ITEMS = [
  "cstr6suwn9.skadnetwork",
  "4fzdc2evr5.skadnetwork",
  "2fnua5tdw4.skadnetwork",
  "ydx93a7ass.skadnetwork",
  "p78axxw29g.skadnetwork",
  "v72qych5uu.skadnetwork",
  "ludvb6z3bs.skadnetwork",
  "cp8zw746q7.skadnetwork",
  "3sh42y64q3.skadnetwork",
  "c6k4g5qg8m.skadnetwork",
  "s39g8k73mm.skadnetwork",
  "wg4vff78zm.skadnetwork",
  "3qy4746246.skadnetwork",
  "f38h382jlk.skadnetwork",
  "hs6bdukanm.skadnetwork",
  "mlmmfzh3r3.skadnetwork",
  "v4nxqhlyqp.skadnetwork",
  "wzmmz9fp6w.skadnetwork",
  "su67r6k2v3.skadnetwork",
  "yclnxrl5pm.skadnetwork",
  "t38b2kh725.skadnetwork",
  "7ug5zh24hu.skadnetwork",
  "gta9lk7p23.skadnetwork",
  "vutu7akeur.skadnetwork",
  "y5ghdn5j9k.skadnetwork",
  "v9wttpbfk9.skadnetwork",
  "n38lu8286q.skadnetwork",
  "47vhws6wlr.skadnetwork",
  "kbd757ywx3.skadnetwork",
  "9t245vhmpl.skadnetwork",
  "a2p9lx4jpn.skadnetwork",
  "22mmun2rn5.skadnetwork",
  "44jx6755aq.skadnetwork",
  "k674qkevps.skadnetwork",
  "4468km3ulz.skadnetwork",
  "2u9pt9hc89.skadnetwork",
  "8s468mfl3y.skadnetwork",
  "klf5c3l5u5.skadnetwork",
  "ppxm28t8ap.skadnetwork",
  "kbmxgpxpgc.skadnetwork",
  "uw77j35x4d.skadnetwork",
  "578prtvx9j.skadnetwork",
  "4dzt52r2t5.skadnetwork",
  "tl55sbb4fm.skadnetwork",
  "c3frkrj4fj.skadnetwork",
  "e5fvkxwrpn.skadnetwork",
  "8c4e2ghe7u.skadnetwork",
  "3rd42ekr43.skadnetwork",
  "97r2b46745.skadnetwork",
  "3qcr597p9d.skadnetwork",
];

// Release builds shrink code with R8 (full mode), and the Kakao SDK ships almost no consumer rules.
// These are Kakao's documented rules ("선택: 프로가드 규칙"): they keep the Gson-parsed models
// (OAuthToken.idToken, User) and the Retrofit interfaces, without which Kakao login can fail only
// in Play builds (DEC-34).
const KAKAO_SDK_PROGUARD_RULES = [
  "-keep class com.kakao.sdk.**.model.* { <fields>; }",
  "-dontwarn org.bouncycastle.jsse.**",
  "-dontwarn org.conscrypt.*",
  "-dontwarn org.openjsse.**",
  "-if interface * { @retrofit2.http.* <methods>; }",
  "-keep,allowobfuscation interface <1>",
  "-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation",
  "-if interface * { @retrofit2.http.* public *** *(...); }",
  "-keep,allowoptimization,allowshrinking,allowobfuscation class <3>",
  "-keep,allowobfuscation,allowshrinking class retrofit2.Response",
];

module.exports = {
  expo: {
    name: "오늘의 문장",
    slug: "daily-english-sentence",
    version: "2.0.2",
    orientation: "portrait",
    icon: "./src/assets/icon/icon.png",
    scheme: "dailyenglish",
    jsEngine: "jsc",
    userInterfaceStyle: "automatic",
    newArchEnabled: true,
    splash: {
      backgroundColor: "#F7F8FF",
    },
    ios: {
      ...(HAS_FIREBASE_IOS ? { googleServicesFile: FIREBASE_IOS_FILE } : {}),
      bundleIdentifier: IOS_BUNDLE_IDENTIFIER,
      appleTeamId: APPLE_TEAM_ID,
      supportsTablet: true,
      buildNumber: "14",
      entitlements: {
        "com.apple.security.application-groups": [APP_GROUP_IDENTIFIER],
      },
      infoPlist: {
        CFBundleDisplayName: "오늘의 문장",
      },
    },
    android: {
      ...(HAS_FIREBASE_ANDROID ? { googleServicesFile: FIREBASE_ANDROID_FILE } : {}),
      package: "com.dailyenglish.sentences",
      // Google Play accepts only a versionCode higher than any upload so far (2.0.1 was 1).
      versionCode: 2,
    },
    web: {
      bundler: "metro",
    },
    plugins: [
      ...(HAS_FIREBASE_IOS || HAS_FIREBASE_ANDROID ? ["@react-native-firebase/app"] : []),
      "expo-font",
      "./plugins/withPodDeploymentTarget",
      "./plugins/withSceneLifecycle",
      "./plugins/withAndroidReleaseSigning",
      "expo-router",
      "expo-notifications",
      "expo-apple-authentication",
      [
        "expo-audio",
        {
          // Pronunciation assessment records only while the user holds the record button (PRD 5.4).
          microphonePermission:
            "영어 문장을 직접 발음하고 발음 평가를 받기 위해 마이크를 사용합니다.",
          recordAudioAndroid: true,
          // Audio stops when the app leaves the foreground, so no background modes or services.
          enableBackgroundPlayback: false,
          enableBackgroundRecording: false,
        },
      ],
      ...GOOGLE_SIGN_IN_PLUGINS,
      [
        "react-native-google-mobile-ads",
        {
          androidAppId: ADMOB_ANDROID_APP_ID,
          iosAppId: ADMOB_IOS_APP_ID,
          delayAppMeasurementInit: true,
          skAdNetworkItems: ADMOB_SK_AD_NETWORK_ITEMS,
        },
      ],
      [
        "./plugins/withDailyEnglishWidget",
        {
          groupIdentifier: APP_GROUP_IDENTIFIER,
          developmentTeam: APPLE_TEAM_ID,
          widgetBundleIdentifier: WIDGET_BUNDLE_IDENTIFIER,
        },
      ],
      [
        "expo-build-properties",
        {
          ios: {
            useFrameworks: "static",
            forceStaticLinking: ["RNFBApp", "RNFBAnalytics"],
            extraPods: GOOGLE_SIGN_IN_EXTRA_IOS_PODS,
            deploymentTarget: "17.0",
            // Prebuilt Expo XCFrameworks are tied to the Swift version they were built with;
            // build from source so Xcode upgrades don't break the build.
            usePrecompiledModules: false,
          },
          android: {
            extraMavenRepos: [
              "https://devrepo.kakao.com/nexus/content/groups/public/",
            ],
            extraProguardRules: [
              "-keep class com.google.android.gms.internal.consent_sdk.** { *; }",
              ...KAKAO_SDK_PROGUARD_RULES,
            ].join("\n"),
            kotlinVersion: "2.1.20",
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
          },
        },
      ],
      [
        "@react-native-kakao/core",
        {
          nativeAppKey: "bb53ac5001095de0bcbd0b3a539fbdf0",
          android: {
            authCodeHandlerActivity: true,
          },
          ios: {
            handleKakaoOpenUrl: true,
          },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      firebaseAnalytics: { ios: HAS_FIREBASE_IOS, android: HAS_FIREBASE_ANDROID },
      appGroupIdentifier: APP_GROUP_IDENTIFIER,
    },
  },
};
