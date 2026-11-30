# ぱしゃりん — TECHNICAL_DESIGN.md
Version: 2.1  
Project name: ぱしゃりん  
対象OS：Android / iOS

---

## 1. 技術設計の目的

本書は「ぱしゃりん」のシステム構成、データ設計、写真アクセス、AI処理、クラウド連携、広告・課金、セキュリティ、性能要件を定義する。実装時はMASTER_PROMPT.mdと併せて参照する。

## 2. 基本方針（確定）

| 項目 | 方針 |
|---|---|
| 写真の保管 | スマートフォン本体の写真ライブラリを直接参照 |
| 写真の複製 | アプリ領域へ一括複製しない |
| 基本AI | 端末内処理 |
| 高度AI | 明示的な同意後にクラウド処理 |
| 対応OS | Android・iOS |
| 開発基盤 | Flutter / Dart |
| 収益化 | 無料＋広告＋有料プレミアム |

## 3. 全体アーキテクチャ

```text
┌────────────────────────────────────────────┐
│              Flutter Presentation          │
│ Home / Timeline / Photo / Album / Search   │
└──────────────────────┬─────────────────────┘
                       │
┌──────────────────────▼─────────────────────┐
│           State Management (Riverpod)      │
└──────────────────────┬─────────────────────┘
                       │
┌──────────────────────▼─────────────────────┐
│                 Use Cases                  │
│ SyncPhotos / Analyze / Search / Albums     │
└───────────────┬─────────────────┬──────────┘
                │                 │
┌───────────────▼────────┐ ┌──────▼──────────────┐
│ Repositories           │ │ AI Service Layer    │
│ Photo / Album / Person │ │ On-device / Cloud   │
└───────────────┬────────┘ └──────┬──────────────┘
                │                 │
┌───────────────▼────────┐ ┌──────▼──────────────┐
│ OS Photo Library       │ │ Cloud API (opt-in)  │
│ Android / PhotoKit     │ │ Functions / Run     │
└────────────────────────┘ └─────────────────────┘
                │
┌───────────────▼──────────────────────────────┐
│ Local Database (SQLite / Drift)              │
│ references / analysis / albums / preferences │
└──────────────────────────────────────────────┘
```

### レイヤー責務
- Presentation：画面表示、ユーザー操作、表示状態
- State Management：画面状態・非同期状態管理
- Use Cases：アプリのユースケース
- Repository：データ取得元を抽象化
- Data Sources：OS写真ライブラリ、ローカルDB、クラウドAPI
- AI Service：端末内AIとクラウドAIを分離

UIからOS APIやSQLを直接呼び出さない。

## 4. Flutterアプリ構成案

```text
lib/
  main.dart
  app/
    app.dart
    router.dart
    theme/
  core/
    errors/
    logging/
    permissions/
    utils/
  features/
    onboarding/
    home/
    photos/
      data/
      domain/
      presentation/
    albums/
    children/
    persons/
    analysis/
    search/
    cloud_ai/
    subscription/
    settings/
  shared/
    widgets/
    services/
```

- `data`：DB・OS API・API通信
- `domain`：Entity、Repository interface、UseCase
- `presentation`：画面、Widget、Provider
- 機能ごとに分割し、巨大な単一ファイルを作らない。

## 5. 写真ライブラリアクセス

### 5.1 Android
- MediaStoreまたはPhoto Picker等の推奨APIを利用する。
- Androidバージョンごとのメディア権限仕様を確認する。
- Android 13以降の画像・動画権限、Android 14以降の部分アクセス等に対応する。
- ユーザーが選択した写真だけにアクセスする方式を検討し、アプリの機能に必要な権限だけを要求する。
- URI、MediaStore ID、更新日時等を使って参照情報を管理する。
- 権限が失われたURIは参照不可として処理し、クラッシュさせない。

### 5.2 iOS
- PhotoKitを利用する。
- `PHAuthorizationStatus`等を確認し、未許可・限定アクセス・許可・拒否を区別する。
- Limited Photos Libraryでユーザーが選択した写真だけを扱えるようにする。
- 必要に応じて写真選択範囲の追加・変更を案内する。
- `localIdentifier`等を参照キーとして管理する。
- 写真の削除・編集・同期変更を検知し、ローカルDBを整合させる。

### 5.3 共通仕様
PhotoRepositoryはOS差分を隠蔽する。

想定インターフェース例：
```dart
abstract interface class PhotoRepository {
  Future<PhotoPermissionState> getPermissionState();
  Future<PhotoPermissionState> requestPermission();
  Future<PhotoPage> getPhotos({String? cursor, int limit = 100});
  Future<PhotoAsset?> getPhotoById(String assetId);
  Stream<PhotoLibraryChange> watchLibraryChanges();
}
```

上記は設計例であり、採用する写真アクセスプラグインの実際のAPIに合わせて調整する。

## 6. ローカルデータベース

SQLite + Drift等を候補とする。写真本体は保存せず、参照情報・アプリ固有データを保存する。

### 6.1 テーブル案

#### photos
- id：内部ID
- asset_id：OS側の写真識別子
- platform：android / ios
- media_type：image / video
- created_at：撮影日時
- modified_at：OS側更新日時
- width / height
- duration_ms：動画の場合
- is_favorite_cache：お気に入り状態のキャッシュ（OS側状態との同期方針を定義）
- availability：available / permission_limited / missing
- last_synced_at

`asset_id`はOS・アプリの状況により変化・無効化する可能性を考慮する。写真参照が切れた場合もDB整合性を維持する。

#### children
- id
- display_name
- birthday（任意。ユーザーが登録した場合のみ）
- created_at
- updated_at

生年月日等は必要な場合のみ保存し、画面上の月齢表示等に利用する。

#### persons
- id
- display_name（任意）
- identification_status：unconfirmed / confirmed
- created_at
- updated_at

#### photo_persons
- photo_id
- person_id
- confidence
- confirmation_status：suggested / confirmed / rejected
- source：manual / on_device_model

#### events
- id
- name
- start_date
- end_date
- category
- source：manual / ai_suggestion

#### photo_events
- photo_id
- event_id
- confidence
- confirmation_status

#### albums
- id
- title
- description
- created_at
- updated_at

#### album_photos
- album_id
- photo_id
- sort_order
- added_at

#### photo_groups
- id
- group_type：similar / burst
- created_at

#### photo_group_items
- group_id
- photo_id
- score
- is_recommended_best

#### ai_analyses
- id
- photo_id
- analysis_type
- result_json
- model_name
- model_version
- status：queued / running / completed / failed / skipped
- created_at
- updated_at

#### app_settings
- key
- value
- updated_at

#### consent_records
- id
- consent_type
- scope_description
- granted_at
- revoked_at
- policy_version

#### subscription_status
- platform
- product_id
- status
- expires_at
- last_verified_at

購入の正当性はストアまたは安全なサーバー側検証を基本とし、ローカル値だけを信用しない。

### 6.2 インデックス
- photos(asset_id) UNIQUE
- photos(created_at)
- photos(availability)
- ai_analyses(photo_id, analysis_type)
- album_photos(album_id, sort_order)
- photo_group_items(group_id)

DBマイグレーションを用意し、スキーマ変更で既存データを失わない。

## 7. 端末内AI設計

### 7.1 処理候補
- ブレ・ピンぼけスコア
- 明るさ・露出評価
- 類似画像検出
- 連写グループ化
- ベストショット候補
- 顔検出
- 人物グループ候補

モデル・画像処理ライブラリは、ライセンス、商用利用可否、モデルサイズ、端末対応、精度を確認して決定する。

### 7.2 解析パイプライン
```text
写真メタデータ同期
      ↓
解析対象の選定
      ↓
サムネイル／縮小画像の取得
      ↓
品質チェック
      ↓
類似度・連写判定
      ↓
必要な場合のみ顔検出
      ↓
結果をローカルDBへ保存
      ↓
UIへ進捗通知
```

### 7.3 バッチ制御
- 初回は少数バッチで開始する。
- 画面表示・ユーザー操作を解析より優先する。
- 進捗を永続化し、中断後に再開できるようにする。
- 端末が高温、低バッテリー、低ストレージの場合は一時停止・間引きを行う。
- 同じ写真・同じモデル版の結果を再利用する。
- モデル更新時は必要な解析だけを再実行する。

### 7.4 人物識別の注意
顔検出と同一人物判定は別。人物識別は誤判定が起こり得るため、候補表示とユーザー確認を必須にする。顔特徴量を保存する場合は、保存の必要性・暗号化・削除・バックアップ対象・端末外送信の有無を明確化する。初期MVPでは人物識別を必須にしない。

## 8. クラウドAI設計（オプトイン）

### 8.1 構成候補
- API：Firebase Cloud FunctionsまたはCloud Run
- 認証：必要性を検討し、アカウント不要で成立する機能は不要な認証を要求しない
- 課金・利用枠：サーバー側で管理
- 画像保存：原則として恒久保存しない。処理に必要な一時保存がある場合は保存先・期間・削除処理を設計する。

### 8.2 API案
```text
POST /v1/ai/analyze
POST /v1/ai/search
GET  /v1/usage
GET  /v1/subscription/status
POST /v1/account/data/delete
```

APIの認証方式、レート制限、入力サイズ、タイムアウト、リトライ、エラー形式を定義する。APIキーやモデルプロバイダーの秘密情報はサーバー側で管理する。

### 8.3 送信前の同意UI
最低限、以下を表示する。
- 何の機能のために送るか
- どの写真が送信されるか
- どのサービス／事業者が処理するか
- 保存の有無と保存期間
- 利用料金またはプレミアム枠の消費
- 同意しない場合も基本機能を利用できること

同意は機能・目的に応じて分け、撤回可能にする。送信対象をユーザーが確認できるようにする。

## 9. 画面・状態設計

| 画面 | 主な内容 | 主な状態 |
|---|---|---|
| 初回案内 | アプリ説明、プライバシー | 初回／完了 |
| 権限案内 | 写真アクセス許可 | 未要求／限定／許可／拒否 |
| ホーム | 最近の写真、整理状況 | 読込中／空／表示／エラー |
| 写真一覧 | 日付別・月別一覧 | ページ読込／追加読込 |
| 写真詳細 | 写真、解析結果 | 表示／参照不可 |
| 解析状況 | 進捗、停止・再開 | 待機／実行／停止／失敗 |
| 類似写真 | グループとおすすめ | 未解析／候補／確認済み |
| 削除候補 | 候補と確認操作 | 候補なし／候補あり |
| 子ども管理 | 表示名等の登録・編集 | 未登録／登録済み |
| アルバム | 作成・編集・写真追加 | 空／表示 |
| 検索 | 条件・キーワード | 未入力／結果／0件 |
| クラウドAI | 同意・送信確認 | 未同意／同意／撤回 |
| プレミアム | プラン・購入復元 | 未購入／有効／期限切れ |
| 設定 | 権限、プライバシー、データ | 通常／警告 |

すべての非同期画面にローディング、空状態、エラー状態、再試行導線を用意する。

## 10. 削除候補の安全設計

- AIは候補を提示するだけ。
- 一括削除ボタンを初期画面で目立たせない。
- 削除対象のサムネイル・枚数を確認できる。
- ユーザーが個別または複数選択する。
- 最終確認画面で対象数と操作内容を明示する。
- OSの正式な削除API・確認フローを利用する。
- 権限やOS制約で削除できない場合は失敗理由を表示する。
- 削除後に参照状態を同期する。
- アプリ独自のDB情報だけを消して、元写真も消えたと誤認させない。

## 11. 広告・課金

### 無料版
- 基本の写真閲覧・日付整理
- 基本的な端末内解析
- お気に入り・基本アルバム
- 広告

### プレミアム候補
- 広告非表示
- 高度なAI検索・分類の利用枠
- 追加アルバム・整理機能

### 実装要件
- AdMob等のSDKを候補とする。
- 写真・顔情報を広告SDKへ渡さない。
- Google Play BillingとApple In-App Purchaseを利用する。
- 購入復元を実装する。
- 購入・解約・返金・期限切れ・端末変更を考慮する。
- ストアの最新要件に沿ってサブスクリプションを設計する。
- 子ども向けアプリ該当性や広告ポリシーを公開前に確認する。

## 12. エラー・例外処理

| 状況 | 対応 |
|---|---|
| 写真権限拒否 | 機能制限を説明し、設定画面への導線を表示 |
| 部分アクセス | 選択済み写真のみ表示し、追加選択を案内 |
| 写真参照切れ | unavailableとして扱い、再同期 |
| DBエラー | ログ記録、復旧可能な操作を提示 |
| 解析失敗 | failed状態を保存し、再試行可能にする |
| 端末容量不足 | 解析停止、容量確保を案内 |
| 低バッテリー・高温 | バッチ処理を一時停止 |
| オフライン | ローカル機能を継続、クラウド機能は待機 |
| クラウドタイムアウト | 過剰再送を避けて再試行導線を表示 |
| 同意撤回 | 以後の送信を停止し、必要な削除手順を案内 |
| 課金照会失敗 | 有効状態を誤って確定せず、再確認を促す |

ログには個人写真、画像バイナリ、顔特徴量、不要な個人情報を含めない。

## 13. 性能要件

- 1万～5万枚以上の写真ライブラリを想定する。
- 写真一覧はページングする。
- サムネイルを優先し、原寸画像の一括読み込みを避ける。
- 解析キューは小分けにし、中断・再開可能にする。
- UIスレッドを長時間ブロックしない。
- メモリ・CPU・温度・バッテリー消費を計測する。
- 差分同期を基本とする。
- DBのインデックスとクエリを検証する。
- 低価格帯Android端末を含む実機テストを行う。

## 14. セキュリティ・プライバシー

- HTTPS必須。
- 秘密鍵・APIキーをクライアントに含めない。
- クラウド送信は明示同意制。
- 写真データをログ・分析SDKへ送らない。
- ローカルDBのバックアップ・暗号化方針を決める。
- 同意履歴を保存し、撤回できるようにする。
- アプリ内データの削除・初期化を提供する。
- 外部SDKのデータ収集項目を確認する。
- プライバシーポリシーとストア申告を実際の挙動に一致させる。

## 15. 外部サービス連携

Google Photos、Google Drive、Amazon Photos、LINE等は、公式API・規約・審査・技術的制約を確認してから将来機能として判断する。LINEの既存トーク履歴やアルバムを無条件に取得できる前提にしない。初期版ではOS共有シートなど、利用可能性が明確な手段を優先する。

## 16. テスト計画

### 単体テスト
- 写真メタデータ変換
- 日付・月齢計算
- 品質スコア計算
- 類似度判定
- DB CRUD
- 同意状態判定
- 課金状態変換

### 結合テスト
- 写真アクセス→DB同期
- 解析キュー→解析→DB保存
- アルバム作成→写真追加・削除
- 権限変更→差分同期
- クラウド同意→送信→結果保存
- 購入→状態確認→復元

### 実機テスト
- Android複数OSバージョン
- iOS複数バージョン
- 部分アクセス・限定アクセス
- 1万枚以上の写真ライブラリ
- 低メモリ端末
- オフライン・通信不安定
- バックグラウンド中断・復帰

## 17. MVP実装順

1. FlutterプロジェクトとCI
2. Android/iOS起動
3. 写真権限・写真一覧
4. 写真詳細
5. ローカルDBと差分同期
6. 日付別整理・お気に入り
7. 端末内の基本品質チェック
8. 類似写真候補
9. UI・アクセシビリティ・性能改善

人物識別、クラウドAI、広告、課金はMVPの安定後に追加する。

## 18. iOSビルド環境

iOSのビルド・署名・実機確認・App Store提出にはmacOSとXcodeが必要。Windowsのみでは完結しない。MacまたはmacOSクラウドCIを利用する。Flutter共通コードの開発はWindowsでも進められるが、iOS最終確認はMac環境で行う。

## 19. 技術選定時の確認事項

実装開始時および公開前に、次を公式資料で再確認する。
- Flutter/Dartの安定版とサポート状況
- Android写真・メディア権限の最新仕様
- iOS PhotoKit・Limited Photos Libraryの最新仕様
- 使用するAIモデル・SDKの商用利用条件
- AdMobのポリシーと子ども向け広告要件
- Google Play Billing / Apple In-App Purchaseの最新要件
- クラウドAI事業者のデータ保持・学習利用・地域・料金条件
