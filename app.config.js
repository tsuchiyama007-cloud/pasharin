// app.json の設定に、ビルド環境ごとの値を加える。
// - EXPO_BASE_URL：GitHub Pages（https://<ユーザー名>.github.io/<リポジトリ名>/）で公開するときのパス
//   （.github/workflows/deploy-pwa.yml が自動で設定）
// - ANDROID_VERSION_CODE：Android の通し番号（versionCode）。Google Play には毎回大きい番号で出す必要がある
//   （.github/workflows/build-android.yml が自動で設定）
// - IOS_BUILD_NUMBER：iPhone のビルド番号（buildNumber）。App Store にも毎回大きい番号で出す必要がある
//   （.github/workflows/build-ios.yml が自動で設定）
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    ...(process.env.ANDROID_VERSION_CODE ? { versionCode: Number(process.env.ANDROID_VERSION_CODE) } : {}),
  },
  ios: {
    ...config.ios,
    ...(process.env.IOS_BUILD_NUMBER ? { buildNumber: String(process.env.IOS_BUILD_NUMBER) } : {}),
  },
  experiments: {
    ...config.experiments,
    ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}),
  },
});
