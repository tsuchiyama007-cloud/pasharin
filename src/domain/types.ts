/**
 * アプリ全体で使う型。
 * 写真の本体（画像データ）はここに出てこない。アプリが持つのは「OS の写真を指す参照」と
 * アプリ独自の情報（お気に入り・解析結果・設定）だけ（MASTER_PROMPT 2-1, 5.1）。
 */

export type Platform = 'android' | 'ios' | 'web';

/** 写真ライブラリへのアクセス状態（TECHNICAL_DESIGN 5.2 / 9） */
export type PhotoPermissionState =
  | 'undetermined' // まだ聞いていない
  | 'limited' // 一部の写真だけ許可（iOS 限定アクセス／Android 14+ 部分アクセス）
  | 'granted' // すべて許可
  | 'denied' // 拒否
  | 'unavailable'; // この環境では写真ライブラリを使えない

/** 写真の参照状態 */
export type Availability = 'available' | 'permission_limited' | 'missing';

/** OS の写真ライブラリから読み取ったメタデータ（1枚分） */
export interface LibraryPhoto {
  /** OS 側の識別子（Android：MediaStore ID、iOS：localIdentifier、ブラウザ：ファイルの指紋） */
  assetId: string;
  mediaType: 'image' | 'video';
  /** 撮影日時（ミリ秒）。分からないときは null */
  createdAt: number | null;
  /** OS 側の更新日時（ミリ秒）。解析結果を作り直すかの判断に使う */
  modifiedAt: number | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** OS 側の「お気に入り」状態（読み取りだけ。アプリから OS 側は書き換えない） */
  isOsFavorite: boolean;
  filename: string | null;
}

/** ローカル DB に保存している写真の参照情報 */
export interface PhotoRecord extends LibraryPhoto {
  id: number;
  platform: Platform;
  /** アプリ内のお気に入り */
  isFavorite: boolean;
  availability: Availability;
  lastSyncedAt: number;
}

/** 品質チェックの判定 */
export type QualityLabel = 'ok' | 'maybe_blurry' | 'too_dark' | 'too_bright';

export interface QualityResult {
  /** 0〜100。大きいほど「見返しやすい写真」の可能性が高い */
  score: number;
  /** 当てはまる注意点（複数可）。空なら問題なし */
  labels: QualityLabel[];
  /** 明るさの平均（0〜255） */
  brightness: number;
  /** シャープさ（ラプラシアン分散。大きいほどくっきり） */
  sharpness: number;
  /** コントラスト（明るさの標準偏差） */
  contrast: number;
  /** 似た写真を探すための 64bit ハッシュ（16進数）。将来の「類似写真」機能で使う */
  dHash: string;
}

export type AnalysisStatus = 'queued' | 'running' | 'completed' | 'failed' | 'skipped';

export interface AnalysisRecord {
  photoId: number;
  analysisType: 'quality';
  status: AnalysisStatus;
  result: QualityResult | null;
  modelName: string;
  modelVersion: string;
  /** 解析したときの写真の更新日時。写真が編集されたら解析し直す */
  photoModifiedAt: number | null;
  error: string | null;
  updatedAt: number;
}

/** 写真一覧の絞り込み */
export type PhotoFilter =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'quality'; label: QualityLabel };
