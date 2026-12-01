# ぱしゃりん

子どもの写真を、見返しやすく。スマホの写真を日付ごとに並べて、ブレ・ピンぼけや暗すぎる写真の「候補」を教えてくれるアプリです。

- 写真はスマホの中のまま（アプリにコピーしません）
- 解析はスマホの中だけで行い、写真を外に送りません
- アプリが写真を削除・変更することはありません

1つのコードから、**Android アプリ・iPhone アプリ・PWA（ブラウザ版）** を作ります。仕様は `docs/` の MASTER_PROMPT.md と TECHNICAL_DESIGN.md、仕様書との違いは `SPEC_NOTES.md` にあります。

## いまできること

| 機能 | 内容 |
|---|---|
| 写真ライブラリ | Android（MediaStore）・iPhone（PhotoKit）の写真を直接参照。「一部の写真だけ許可」にも対応 |
| 一覧 | 日・月・年ごとの見出し付き一覧。大量の写真でも少しずつ読み込む |
| 写真の詳細 | 大きく表示、撮影日時・大きさ、品質チェックの結果 |
| お気に入り | アプリ内のお気に入り（OS の写真は変更しない） |
| 品質チェック | ブレ・ピンぼけ／暗すぎ／明るすぎの候補（端末内）。少しずつ進め、中断しても続きから再開 |
| 似ている写真・ベストショット | 連写や続けて撮った似ている写真をまとめ、いちばん見返しやすい1枚（👑 おすすめ）を示す（端末内） |
| アルバム | 好きな名前でアルバムを作る。写真は「選択」（または長押し）でまとめて追加・外す、アルバムの「＋ 写真を追加」でまとめて選ぶ、写真の詳細から1枚ずつ、のどれでも入れられる（写真はコピーしない） |
| まとめて選択 | 写真・お気に入り・検索・子ども・アルバムの一覧で、複数の写真を選んで、アルバムに追加・お気に入り・アルバムから外す。日付の見出しの「すべて選択」で、その日の写真をまとめて選べる |
| 子ども | 名前（ニックネーム）と誕生日を登録。写真に「写っている子ども」を付けると子どもごとに見られ、一覧の見出しと写真の詳細に「何歳何か月」を表示 |
| 検索 | ファイル名・アルバム名・子どもの名前、撮った年月、子ども、アルバム、お気に入り、チェック結果で絞り込み |
| 同期 | 写真の追加・削除・許可の変更を反映。消えた写真は「参照不可」にして記録は残す |
| 設定 | 写真へのアクセスの確認・変更、自動チェックの切り替え、最初の案内画面に戻る、アプリ内データの削除 |

顔の検出・人物識別・クラウド AI・広告・課金・削除候補からの削除は、まだ作っていません（SPEC_NOTES.md 4）。

## 出力されるもの

GitHub に push すると、GitHub Actions が自動で作ります。

| 出力先 | ワークフロー | いつ動く | できるもの |
|---|---|---|---|
| PWA（ブラウザ版） | `deploy-pwa.yml` | main に push | GitHub Pages で公開：`https://<ユーザー名>.github.io/<リポジトリ名>/` |
| Android | `build-android.yml` | main に push／タグ | AAB（Google Play 用）と APK（実機確認用） |
| iPhone | `build-ios.yml` | 手動実行／タグ | シミュレーター用アプリ（いつも）、IPA（署名の登録後）、TestFlight へのアップロード（API キーの登録後） |

できたファイルは、Actions の実行結果ページの下にある **Artifacts** からダウンロードできます（30日間）。`v0.1.0` のようなタグを push すると、Releases ページにも添付されます。

iPhone 版を push のたびに動かさないのは、非公開リポジトリでは macOS の実行時間が Linux の10倍として数えられるためです（GitHub の無料枠を早く使い切らないように）。

## GitHub での初回設定

1. GitHub で新しいリポジトリを作ります（例：`pasharin`）。
2. このフォルダの中身をアップロード（または push）します。
3. **Settings → Pages → Source** を「**GitHub Actions**」にします（PWA の公開に必要）。
4. **Actions** タブで、ワークフローが動いていることを確認します。

## ブラウザで試す

公開された PWA を開くと、ブラウザ版が動きます。

- 「**お試し写真で試す**」：架空のイラスト写真 14 枚で、一覧・お気に入り・品質チェックを試せます（ブレ・暗い・明るい写真をわざと混ぜています）。
- 「**写真を選ぶ**」：手元の写真を選んで試せます。写真はブラウザの中だけで扱い、送信しません。ページを閉じると見えなくなります（お気に入りとチェック結果は残り、同じ写真を選び直すと戻ります）。
- スマホのブラウザで「ホーム画面に追加」すると、アプリのように使えます。一度開けば電波がなくても起動します。

Claude のアーティファクト（claude.ai 上のページ）でも同じブラウザ版を試せます。`npm run build:artifact` で `artifact/` に書き出したファイルを公開します（アーティファクトでは Service Worker が使えないため、ホーム画面への追加とオフライン起動は GitHub Pages 版で確認します）。

ブラウザからはスマホの写真ライブラリを直接読めないため、写真ライブラリ全体の整理はスマホアプリ版で行います（SPEC_NOTES.md 3）。

## Android の署名鍵の登録（Google Play に出すとき）

署名鍵を登録しないと、テスト用のデバッグ鍵で署名します（APK は実機で試せますが、AAB は Google Play に出せません）。

1. アップロード鍵を作ります（JDK の `keytool` を使います。**作った鍵とパスワードはなくさないよう、安全な場所に保管**してください）。

   ```bash
   keytool -genkeypair -v -keystore upload-keystore.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```

   名前などを聞かれたら、個人名や会社名を入れたくない場合は空欄（Enter）で構いません。

2. 鍵を文字にします。

   ```bash
   # Mac / Linux
   base64 -i upload-keystore.jks | tr -d '\n' > keystore-base64.txt
   # Windows（PowerShell）
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("upload-keystore.jks")) | Out-File -Encoding ascii keystore-base64.txt
   ```

3. GitHub の **Settings → Secrets and variables → Actions → New repository secret** で登録します。

   | 名前 | 中身 |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | `keystore-base64.txt` の中身 |
   | `ANDROID_KEYSTORE_PASSWORD` | キーストアのパスワード |
   | `ANDROID_KEY_ALIAS` | `upload`（上のコマンドの `-alias`） |
   | `ANDROID_KEY_PASSWORD` | 鍵のパスワード（キーストアと同じなら登録しなくてよい） |

通し番号（versionCode）は Actions の実行番号を使います。番号を飛ばしたいときは **Variables** に `VERSION_CODE_OFFSET` を登録します。

## iPhone 版の署名（実機・TestFlight で使うとき）

署名なしでも、シミュレーター用のビルドは毎回作られます（ビルドが通るかの確認用）。実機で動かしたり App Store に出したりするには、**Apple Developer Program（有料）** への登録が必要です。Mac がなくても、次の手順で準備できます。

1. 秘密鍵と証明書署名要求（CSR）を作ります（Windows は Git Bash などで `openssl` を使います）。

   ```bash
   openssl genrsa -out ios-dist.key 2048
   openssl req -new -key ios-dist.key -out ios-dist.csr -subj "/CN=pasharin"
   ```

2. [Apple Developer](https://developer.apple.com/account/) の **Certificates** で「Apple Distribution」証明書を作り、`ios-dist.csr` をアップロードして、できた `distribution.cer` をダウンロードします。
3. 証明書を `.p12` にまとめます（パスワードを決めて入力します）。

   ```bash
   openssl x509 -inform DER -in distribution.cer -out distribution.pem
   openssl pkcs12 -export -legacy -inkey ios-dist.key -in distribution.pem -out ios-dist.p12
   ```

4. **Identifiers** で App ID `com.pasharin.app` を登録し、**Profiles** で「App Store Connect」用のプロビジョニングプロファイルを作ってダウンロードします（`.mobileprovision`）。
5. `.p12` と `.mobileprovision` を、Android の手順2と同じ方法で base64 の文字にし、Secrets に登録します。

   | 名前 | 中身 |
   |---|---|
   | `IOS_CERTIFICATE_P12_BASE64` | `.p12` を base64 にしたもの |
   | `IOS_CERTIFICATE_PASSWORD` | `.p12` のパスワード |
   | `IOS_PROVISIONING_PROFILE_BASE64` | `.mobileprovision` を base64 にしたもの |
   | `IOS_TEAM_ID` | チーム ID（Apple Developer の Membership に表示される10文字） |

6. （任意）TestFlight へ自動でアップロードするには、[App Store Connect](https://appstoreconnect.apple.com/) でアプリを登録し、**ユーザとアクセス → 統合 → App Store Connect API** でキーを作って、次も登録します。

   | 名前 | 中身 |
   |---|---|
   | `APPSTORE_API_KEY_ID` | キー ID |
   | `APPSTORE_API_ISSUER_ID` | 発行者 ID |
   | `APPSTORE_API_KEY_P8_BASE64` | ダウンロードした `.p8` を base64 にしたもの |

7. **Actions → Build iOS → Run workflow** で実行します。

登録した端末だけに配る（Ad Hoc）場合は、Ad Hoc 用のプロファイルを登録し、**Variables** に `IOS_EXPORT_METHOD` = `release-testing` を登録します。

## 開発

必要なもの：Node.js 22

```bash
npm ci              # 初回だけ
npm run web         # ブラウザで起動（開発用）
npm run typecheck   # 型チェック
npm test            # テスト
npm run build:pwa   # PWA を dist/ に書き出す
npm run build:artifact  # Claude のアーティファクト用に artifact/ に書き出す
```

スマホで開発中の画面を見るには、`npx expo run:android`（Android Studio が必要）や `npx expo run:ios`（Mac と Xcode が必要）を使います。写真ライブラリなどの機能を使うため、Expo Go ではなく開発ビルドが必要です。

### フォルダの構成

```text
src/
  App.tsx                 起動状態に応じて画面を切り替える
  domain/                 計算と型（日付のまとめ方・品質チェック・EXIF の日付など。画面や OS に依存しない）
  data/
    db/                   ローカル DB（SQLite／ブラウザ版はメモリ＋localStorage）とスキーマの変更履歴
    photos/               写真ライブラリ（スマホ：expo-media-library／ブラウザ：選んだファイル）
    pixels/               解析用の縮小画像の読み込み
  services/               同期（SyncService）・品質チェックの実行（AnalysisRunner）
  state/AppContext.tsx    アプリ全体の状態と操作
  ui/                     画面・部品・色
  web/                    PWA の Service Worker の登録
__tests__/                テスト（Jest）
public/                   PWA 用のファイル（manifest・Service Worker・アイコン・お試し写真）
plugins/                  Android のリリース署名の設定
scripts/                  PWA の書き出し・iPhone の署名設定
docs/                     仕様書（MASTER_PROMPT.md・TECHNICAL_DESIGN.md）
SPEC_NOTES.md             仕様との差異・仮決め
.github/workflows/        自動ビルド（PWA・Android・iPhone）
```

## まだ確認できていないこと

- **実機（Android・iPhone）での動作確認はまだです。** 写真ライブラリの読み取り・品質チェック・権限の変更は、実機で確認が必要です。
- Android の AAB / APK を作る最後の工程（Gradle）と、iPhone のビルド（Xcode）は、開発環境では動かせないため、まだ一度も実行していません。ネイティブのプロジェクトの自動生成（権限・アプリ ID・通し番号・署名設定）までは確認済みです。GitHub での初回実行でエラーが出たら、ログを共有してください。
- iPhone の署名付き IPA と TestFlight へのアップロードは、Apple の証明書がないため試していません。
- 品質チェックと似ている写真のしきい値は、お試し写真で決めたものです。実際の写真で誤判定が多くないか、確認と調整が必要です（SPEC_NOTES.md 7・11）。
- 写真の読み込みを速くする変更（SPEC_NOTES.md 13）は、実機でどのくらい速くなったかをまだ測っていません。
- 1万枚以上の写真での速さは未計測です。
