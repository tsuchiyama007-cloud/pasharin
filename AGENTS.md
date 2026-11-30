# AGENTS.md — AI 開発エージェント向けの作業メモ

このリポジトリは「ぱしゃりん」（子どもの写真を整理するアプリ）です。Expo（React Native）で、Android・iPhone・PWA（ブラウザ版）を1つのコードから作ります。

## 最初に読むもの

1. `docs/MASTER_PROMPT.md`（開発の基本指示書）
2. `docs/TECHNICAL_DESIGN.md`（技術設計）
3. `SPEC_NOTES.md`（仕様書との違い・仮決め。**仕様書は Flutter 前提だが、このリポジトリは Expo**。読み替え表あり）

仕様を変えるときは、勝手に決めずに `SPEC_NOTES.md` に「問題点・影響・提案・確認が必要な事項」を書いて承認をもらう。

## 守ること（MASTER_PROMPT 4.3 より）

- 写真の自動削除・無断アップロード・無断共有をしない。写真の元データを変更しない。
- 写真をアプリの領域へコピーしない（OS の写真を参照する）。
- API キーや秘密情報をソースコードに入れない。
- 画面から DB や OS の API を直接呼ばない（`src/state/AppContext.tsx` とサービス経由）。
- アプリ名・ID・コード・コミットに、会社名など関係者の情報を入れない。

## Expo について

Expo は版ごとに API が大きく変わる。記憶に頼らず、`node_modules/<パッケージ>/build/*.d.ts` の型定義か、`package.json` の expo の版に合ったドキュメント（https://docs.expo.dev/versions/v58.0.0/ など）を確認する。
パッケージの追加は `npx expo install <パッケージ>`（SDK に合う版が入る）。
`android/` と `ios/` は `app.json` から自動生成する（手で作らない・編集しない）。ネイティブの設定は `app.json` と `plugins/` で行う。

## コマンド

```bash
npm run typecheck   # 型チェック
npm test            # テスト（Jest）
npm run web         # ブラウザで開発用に起動
npm run build:pwa   # PWA を dist/ に書き出す
```

作業の最後に `npm run typecheck` と `npm test` を通す。完成報告は MASTER_PROMPT 16 の形式で、「ビルド成功」と「実機で正常動作」を区別する。
