/**
 * ローカル DB の窓口。画面やサービスは、この型だけを使う（SQL を直接書かない：TECHNICAL_DESIGN 3）。
 *
 * 実装は2つ：
 * - SqlDatabase：スマホアプリ版。SQLite（expo-sqlite）に保存する
 * - MemoryDatabase：ブラウザ版。メモリ上に持ち、お気に入り・解析結果・設定などをブラウザに保存する
 * どちらも同じテスト（__tests__/database.contract.test.ts）を通す。
 */
import type { AnalyzedPhoto, SimilarGroup } from '../../domain/similarity';
import type {
  AlbumSummary,
  AnalysisRecord,
  Availability,
  Child,
  ChildSummary,
  GroupMember,
  GroupSummary,
  LibraryPhoto,
  Platform,
  PhotoFilter,
  PhotoGroupInfo,
  PhotoRecord,
  QualityLabel,
} from '../../domain/types';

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
  /** 内容が変わって更新した枚数（変わっていない写真は数えない） */
  updated: number;
}

export interface AppDatabase {
  // ── 写真 ──
  /** 写真の参照情報をまとめて登録・更新し、今回の同期で「見つかった」印（syncRun）を付ける */
  upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult>;
  /** 今回の同期で見つからなかった写真の参照状態を変える（削除された／権限外になった） */
  markUnseen(syncRun: number, availability: Exclude<Availability, 'available'>): Promise<number>;
  /** 参照できる写真を新しい順に取得する */
  listPhotos(options: ListOptions): Promise<PhotoRecord[]>;
  countPhotos(filter: PhotoFilter): Promise<number>;
  /** 参照できる写真がある年（新しい順。検索の候補に使う） */
  listYears(): Promise<number[]>;
  getPhoto(id: number): Promise<PhotoRecord | null>;
  getPhotoByAssetId(assetId: string): Promise<PhotoRecord | null>;
  setFavorite(id: number, isFavorite: boolean): Promise<void>;
  /** まとめてお気に入りに入れる・外す */
  setFavorites(ids: number[], isFavorite: boolean): Promise<void>;

  // ── 品質チェック ──
  /** まだ今の版で解析していない画像（新しい順）。写真が編集されていたら解析し直す対象になる */
  getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]>;
  saveAnalysis(record: AnalysisRecord): Promise<void>;
  getAnalysis(photoId: number): Promise<AnalysisRecord | null>;
  getAnalysisStats(modelVersion: string): Promise<AnalysisStats>;
  /** 失敗した解析を「未解析」に戻す（再試行） */
  clearFailedAnalyses(): Promise<number>;

  // ── 似ている写真 ──
  /** グループ分けに使う、解析済みの画像（参照できるもの。写真の番号順） */
  getAnalyzedPhotos(modelVersion: string): Promise<AnalyzedPhoto[]>;
  /** グループ分けの結果で、今のグループをすべて置き換える */
  replaceSimilarGroups(groups: SimilarGroup[], now: number): Promise<void>;
  /** 参照できる写真が2枚以上あるグループ（新しい順） */
  listGroups(limit: number, offset: number): Promise<GroupSummary[]>;
  countGroups(): Promise<number>;
  getGroupMembers(groupId: number): Promise<GroupMember[]>;
  getGroupForPhoto(photoId: number): Promise<PhotoGroupInfo | null>;

  // ── アルバム ──
  listAlbums(): Promise<AlbumSummary[]>;
  createAlbum(title: string, now: number): Promise<number>;
  renameAlbum(id: number, title: string, now: number): Promise<void>;
  /** アルバムを消す（写真は消えない） */
  deleteAlbum(id: number): Promise<void>;
  getAlbumIdsForPhoto(photoId: number): Promise<number[]>;
  setPhotoInAlbum(albumId: number, photoId: number, inAlbum: boolean, now: number): Promise<void>;
  /** まとめて追加する（すでに入っている写真はそのまま）。新しく入った枚数を返す */
  addPhotosToAlbum(albumId: number, photoIds: number[], now: number): Promise<number>;
  /** まとめて外す（写真は消えない）。外した枚数を返す */
  removePhotosFromAlbum(albumId: number, photoIds: number[], now: number): Promise<number>;
  /** アルバムに入っている写真の番号（参照不可の写真も含む） */
  getAlbumPhotoIds(albumId: number): Promise<number[]>;

  // ── 子ども ──
  listChildren(): Promise<ChildSummary[]>;
  /** 新しく登録（id なし）または更新し、id を返す */
  saveChild(child: Omit<Child, 'id'> & { id?: number }, now: number): Promise<number>;
  /** 子どもの登録を消す（写真は消えない） */
  deleteChild(id: number): Promise<void>;
  getChildIdsForPhoto(photoId: number): Promise<number[]>;
  setPhotoChild(childId: number, photoId: number, on: boolean, now: number): Promise<void>;

  // ── 設定 ──
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;

  /** アプリ内のデータをすべて消す（OS の写真は消えない） */
  resetAll(): Promise<void>;
}

export const EMPTY_LABEL_COUNTS = (): Record<QualityLabel, number> => ({ ok: 0, maybe_blurry: 0, too_dark: 0, too_bright: 0 });

/** 絞り込みを、検索条件＋グループの形にそろえる（SQL 版とメモリ版で同じ解釈にするため） */
export function normalizeFilter(filter: PhotoFilter): {
  text: string | null;
  from: number | null;
  to: number | null;
  childId: number | null;
  albumId: number | null;
  groupId: number | null;
  favoritesOnly: boolean;
  label: QualityLabel | null;
} {
  const n = { text: null, from: null, to: null, childId: null, albumId: null, groupId: null, favoritesOnly: false, label: null } as ReturnType<
    typeof normalizeFilter
  >;
  switch (filter.kind) {
    case 'all':
      return n;
    case 'favorites':
      return { ...n, favoritesOnly: true };
    case 'quality':
      return { ...n, label: filter.label };
    case 'album':
      return { ...n, albumId: filter.albumId };
    case 'child':
      return { ...n, childId: filter.childId };
    case 'group':
      return { ...n, groupId: filter.groupId };
    case 'search': {
      const c = filter.criteria;
      const text = c.text?.trim();
      return {
        text: text ? text : null,
        from: c.from ?? null,
        to: c.to ?? null,
        childId: c.childId ?? null,
        albumId: c.albumId ?? null,
        groupId: null,
        favoritesOnly: !!c.favoritesOnly,
        label: c.label ?? null,
      };
    }
  }
}
