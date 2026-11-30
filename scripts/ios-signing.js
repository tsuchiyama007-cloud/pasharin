/**
 * iPhone 版（GitHub Actions）：自動生成された Xcode プロジェクトの「アプリ本体」だけに、手動署名の設定を入れる。
 * （xcodebuild の引数で指定すると、ライブラリ側にも署名設定が入ってビルドに失敗するため）
 *
 * 使い方：node scripts/ios-signing.js <チームID> <プロビジョニングプロファイル名> [署名の種類]
 * 例：    node scripts/ios-signing.js ABCDE12345 "pasharin App Store" "Apple Distribution"
 */
const fs = require('node:fs');
const path = require('node:path');

const [teamId, profileName, identity = 'Apple Distribution'] = process.argv.slice(2);
if (!teamId || !profileName) {
  console.error('使い方：node scripts/ios-signing.js <チームID> <プロファイル名> [署名の種類]');
  process.exit(1);
}

const iosDir = path.join(__dirname, '..', 'ios');
const proj = fs.readdirSync(iosDir).find((f) => f.endsWith('.xcodeproj'));
if (!proj) throw new Error('ios/*.xcodeproj が見つかりません。先に npx expo prebuild --platform ios を実行してください');
const file = path.join(iosDir, proj, 'project.pbxproj');
const { expo } = require('../app.json');
const bundleId = expo.ios.bundleIdentifier;

let text = fs.readFileSync(file, 'utf8');
// アプリ本体の設定（PRODUCT_BUNDLE_IDENTIFIER = アプリの ID の行がある所）だけを書き換える
const line = new RegExp(`(\\n(\\s*)PRODUCT_BUNDLE_IDENTIFIER = "?${bundleId.replace(/\./g, '\\.')}"?;)`, 'g');
let count = 0;
text = text
  .replace(/\n\s*(CODE_SIGN_STYLE|DEVELOPMENT_TEAM|PROVISIONING_PROFILE_SPECIFIER|"CODE_SIGN_IDENTITY\[sdk=iphoneos\*\]") = [^;]*;/g, '')
  .replace(line, (_m, l, indent) => {
    count++;
    return (
      `${l}\n${indent}CODE_SIGN_STYLE = Manual;\n${indent}DEVELOPMENT_TEAM = ${teamId};` +
      `\n${indent}PROVISIONING_PROFILE_SPECIFIER = "${profileName}";\n${indent}"CODE_SIGN_IDENTITY[sdk=iphoneos*]" = "${identity}";`
    );
  });
if (count === 0) throw new Error(`アプリ本体（${bundleId}）の設定が見つかりません`);
fs.writeFileSync(file, text);
console.log(`署名設定を ${count} か所（Debug / Release）に入れました：チーム ${teamId}／プロファイル「${profileName}」`);
