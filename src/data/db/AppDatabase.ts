/**
 * ローカル DB の窓口。画面やサービスは、この型だけを使う（SQL を直接書かない：TECHNICAL_DESIGN 3）。
 *
 * 実装は2つ：
 * - SqlDatabase：スマホアプリ版。SQLite（expo-sqlite）に保存する
 * - MemoryDatabase：ブラウザ版。メモリ上に持ち、お気に入り・解析結果・設定をブラウザに保存する
 * どちらも同じテスト（__tests__/database.contract.test.ts）を通す。
 */
import type { AnalysisRecord, Availability, LibraryPhoto, Platform, PhotoFilter, PhotoRecord, QualityLabel } from '../../domain/types';

export interface ListOptions {
  filter: PhotoFilter;
  limit: number;
  offset: number;
}

export interface AnalysisStats {
  /** 解析対象（参照できる写真の枚数） */
  total: number;
  /** 今の版で解析が終わった枚数 */
  completed: number;
  failed: number;
  byLabel: Record<QualityLabel, number>;
}

export interface UpsertResult {
  inserted: number;
  updated: number;
}

export interface AppDatabase {
  /** 写真の参照情報をまとめて登録・更新し、今回の同期で「見つかった」印（syncRun）を付ける */
  upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult>;
  /** 今回の同期で見つからなかった写真の参照状態を変える（削除された／権限外になった） */
  markUnseen(syncRun: number, availability: Exclude<Availability, 'available'>): Promise<number>;
  /** 参照できる写真を新しい順に取得する */
  listPhotos(options: ListOptions): Promise<PhotoRecord[]>;
  countPhotos(filter: PhotoFilter): Promise<number>;
  getPhoto(id: number): Promise<PhotoRecord | null>;
  getPhotoByAssetId(assetId: string): Promise<PhotoRecord | null>;
  setFavorite(id: number, isFavorite: boolean): Promise<void>;

  /** まだ今の版で解析していない画像（新しい順）。写真が編集されていたら解析し直す対象になる */
  getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]>;
  saveAnalysis(record: AnalysisRecord): Promise<void>;
  getAnalysis(photoId: number): Promise<AnalysisRecord | null>;
  getAnalysisStats(modelVersion: string): Promise<AnalysisStats>;
  /** 失敗した解析を「未解析」に戻す（再試行） */
  clearFailedAnalyses(): Promise<number>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  /** アプリ内のデータをすべて消す（OS の写真は消えない） */
  resetAll(): Promise<void>;
}

export const EMPTY_LABEL_COUNTS = (): Record<QualityLabel, number> => ({ ok: 0, maybe_blurry: 0, too_dark: 0, too_bright: 0 });
