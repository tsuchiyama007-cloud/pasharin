/**
 * Android（Google Play 用）：リリース版を「アップロード鍵」で署名する設定を、自動生成される android/app/build.gradle に追加する。
 *
 * - 環境変数 ANDROID_KEYSTORE_PATH などが設定されているとき（GitHub の Secrets を登録したとき）：アップロード鍵で署名
 * - 設定されていないとき：テスト用のデバッグ鍵で署名（APK を手元のスマホに入れて試す用。Google Play には出せない）
 *
 * android フォルダは毎回 app.json から自動生成されるため、直接編集せずにこのファイルで設定を加える。
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            if (System.getenv('ANDROID_KEYSTORE_PATH')) {
                storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }`;

module.exports = function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes("System.getenv('ANDROID_KEYSTORE_PATH')")) return cfg; // 追加済み

    // 1. signingConfigs に release を追加
    const signingBlock = /signingConfigs\s*\{/;
    if (!signingBlock.test(gradle)) throw new Error('[withAndroidReleaseSigning] signingConfigs が見つかりません');
    gradle = gradle.replace(signingBlock, (m) => `${m}${RELEASE_SIGNING}`);

    // 2. buildTypes の release で、鍵があれば release 署名を使う
    const releaseSigning = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!releaseSigning.test(gradle)) throw new Error('[withAndroidReleaseSigning] release の signingConfig が見つかりません');
    gradle = gradle.replace(
      releaseSigning,
      `$1signingConfig System.getenv('ANDROID_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug`,
    );

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
