/**
 * SQLite 版の DB（スマホアプリ版）。
 * SQL の実行部分は SqlExecutor として外から渡す：
 * - アプリ：expo-sqlite の SQLiteDatabase
 * - テスト：Node.js の node:sqlite をつないだもの（__tests__/helpers/nodeSqlite.ts）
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
import { EMPTY_LABEL_COUNTS, normalizeFilter, type AnalysisStats, type AppDatabase, type ListOptions, type UpsertResult } from './AppDatabase';
import { MIGRATIONS } from './migrations';

type Param = string | number | null;

export interface SqlExecutor {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: Param[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getAllAsync<T>(source: string, params: Param[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params: Param[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

interface PhotoRow {
  id: number;
  asset_id: string;
  platform: Platform;
  media_type: 'image' | 'video';
  filename: string | null;
  created_at: number | null;
  modified_at: number | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  is_os_favorite_cache: number;
  is_favorite: number;
  availability: Availability;
  last_synced_at: number;
}

interface AnalysisRow {
  photo_id: number;
  analysis_type: 'quality';
  status: AnalysisRecord['status'];
  result_json: string | null;
  model_name: string;
  model_version: string;
  photo_modified_at: number | null;
  error: string | null;
  updated_at: number;
}

const PHOTO_COLUMNS =
  'p.id, p.asset_id, p.platform, p.media_type, p.filename, p.created_at, p.modified_at, p.width, p.height, p.duration_ms, p.is_os_favorite_cache, p.is_favorite, p.availability, p.last_synced_at';

/** 新しい順。撮影日時が分からない写真は最後（索引 idx_photos_list_order と同じ式にする） */
const ORDER = 'ORDER BY COALESCE(p.created_at, 0) DESC, p.id DESC';
const AVAILABLE = "p.availability = 'available'";

function toPhoto(r: PhotoRow): PhotoRecord {
  return {
    id: r.id,
    assetId: r.asset_id,
    platform: r.platform,
    mediaType: r.media_type,
    filename: r.filename,
    createdAt: r.created_at,
    modifiedAt: r.modified_at,
    width: r.width,
    height: r.height,
    durationMs: r.duration_ms,
    isOsFavorite: r.is_os_favorite_cache === 1,
    isFavorite: r.is_favorite === 1,
    availability: r.availability,
    lastSyncedAt: r.last_synced_at,
  };
}

/** labels 列は「,too_dark,maybe_blurry,」の形で持ち、LIKE で絞り込む */
export const encodeLabels = (labels: QualityLabel[]) => `,${labels.join(',')},`;

/** LIKE の特別な文字（% と _）をそのままの文字として扱う */
export const likeContains = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function filterSql(filter: PhotoFilter): { where: string; params: Param[] } {
  const f = normalizeFilter(filter);
  const where = [AVAILABLE];
  const params: Param[] = [];
  if (f.favoritesOnly) where.push('p.is_favorite = 1');
  if (f.label) {
    where.push(
      "EXISTS (SELECT 1 FROM ai_analyses a WHERE a.photo_id = p.id AND a.analysis_type = 'quality' AND a.status = 'completed' AND a.labels LIKE ?)",
    );
    params.push(`%,${f.label},%`);
  }
  if (f.albumId != null) {
    where.push('EXISTS (SELECT 1 FROM album_photos ap WHERE ap.photo_id = p.id AND ap.album_id = ?)');
    params.push(f.albumId);
  }
  if (f.childId != null) {
    where.push('EXISTS (SELECT 1 FROM photo_children pc WHERE pc.photo_id = p.id AND pc.child_id = ?)');
    params.push(f.childId);
  }
  if (f.groupId != null) {
    where.push('EXISTS (SELECT 1 FROM photo_group_items gi WHERE gi.photo_id = p.id AND gi.group_id = ?)');
    params.push(f.groupId);
  }
  if (f.from != null) {
    where.push('p.created_at >= ?');
    params.push(f.from);
  }
  if (f.to != null) {
    where.push('p.created_at < ?');
    params.push(f.to);
  }
  if (f.text) {
    const like = likeContains(f.text);
    where.push(`(p.filename LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM album_photos ap JOIN albums al ON al.id = ap.album_id WHERE ap.photo_id = p.id AND al.title LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM photo_children pc JOIN children c ON c.id = pc.child_id WHERE pc.photo_id = p.id AND c.display_name LIKE ? ESCAPE '\\'))`);
    params.push(like, like, like);
  }
  return { where: where.join(' AND '), params };
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export class SqlDatabase implements AppDatabase {
  private constructor(private readonly db: SqlExecutor) {}

  /** DB を開き、必要ならスキーマを最新にする */
  static async open(db: SqlExecutor): Promise<SqlDatabase> {
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    const current = row?.user_version ?? 0;
    for (const m of MIGRATIONS) {
      if (m.version <= current) continue;
      await db.withTransactionAsync(async () => {
        await db.execAsync(m.sql);
        await db.execAsync(`PRAGMA user_version = ${m.version}`);
      });
    }
    return new SqlDatabase(db);
  }

  private async firstPhoto(sql: string, params: Param[]): Promise<PhotoRecord | null> {
    const row = await this.db.getFirstAsync<PhotoRow>(sql, params);
    return row ? toPhoto(row) : null;
  }

  // ── 写真 ──

  async upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult> {
    let inserted = 0;
    let updated = 0;
    if (photos.length === 0) return { inserted, updated };
    await this.db.withTransactionAsync(async () => {
      // 1回の問い合わせで、このページの写真の今の状態をまとめて読む
      const existing = await this.db.getAllAsync<PhotoRow>(
        `SELECT ${PHOTO_COLUMNS} FROM photos p WHERE p.asset_id IN (${placeholders(photos.length)})`,
        photos.map((p) => p.assetId),
      );
      const byAsset = new Map(existing.map((r) => [r.asset_id, r]));
      const unchangedIds: number[] = [];
      for (const ph of photos) {
        const row = byAsset.get(ph.assetId);
        const values: Param[] = [
          platform,
          ph.mediaType,
          ph.filename,
          ph.createdAt,
          ph.modifiedAt,
          ph.width,
          ph.height,
          ph.durationMs,
          ph.isOsFavorite ? 1 : 0,
          syncRun,
          now,
        ];
        if (!row) {
          await this.db.runAsync(
            `INSERT INTO photos (platform, media_type, filename, created_at, modified_at, width, height, duration_ms,
               is_os_favorite_cache, seen_run, last_synced_at, asset_id, availability) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available')`,
            [...values, ph.assetId],
          );
          inserted++;
        } else if (
          row.availability === 'available' &&
          row.platform === platform &&
          row.media_type === ph.mediaType &&
          row.filename === ph.filename &&
          row.created_at === ph.createdAt &&
          row.modified_at === ph.modifiedAt &&
          row.width === ph.width &&
          row.height === ph.height &&
          row.duration_ms === ph.durationMs &&
          row.is_os_favorite_cache === (ph.isOsFavorite ? 1 : 0)
        ) {
          unchangedIds.push(row.id); // 変わっていない写真は、見つかった印だけまとめて付ける
        } else {
          await this.db.runAsync(
            `UPDATE photos SET platform = ?, media_type = ?, filename = ?, created_at = ?, modified_at = ?, width = ?, height = ?,
               duration_ms = ?, is_os_favorite_cache = ?, availability = 'available', seen_run = ?, last_synced_at = ? WHERE id = ?`,
            [...values, row.id],
          );
          updated++;
        }
      }
      if (unchangedIds.length) {
        await this.db.runAsync(`UPDATE photos SET seen_run = ?, last_synced_at = ? WHERE id IN (${placeholders(unchangedIds.length)})`, [
          syncRun,
          now,
          ...unchangedIds,
        ]);
      }
    });
    return { inserted, updated };
  }

  async markUnseen(syncRun: number, availability: Exclude<Availability, 'available'>): Promise<number> {
    const r = await this.db.runAsync('UPDATE photos SET availability = ? WHERE seen_run <> ? AND availability <> ?', [
      availability,
      syncRun,
      availability,
    ]);
    return r.changes;
  }

  async listPhotos({ filter, limit, offset }: ListOptions): Promise<PhotoRecord[]> {
    const f = filterSql(filter);
    const rows = await this.db.getAllAsync<PhotoRow>(`SELECT ${PHOTO_COLUMNS} FROM photos p WHERE ${f.where} ${ORDER} LIMIT ? OFFSET ?`, [
      ...f.params,
      limit,
      offset,
    ]);
    return rows.map(toPhoto);
  }

  async countPhotos(filter: PhotoFilter): Promise<number> {
    const f = filterSql(filter);
    const row = await this.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM photos p WHERE ${f.where}`, f.params);
    return row?.n ?? 0;
  }

  async listYears(): Promise<number[]> {
    const rows = await this.db.getAllAsync<{ y: string }>(
      `SELECT DISTINCT strftime('%Y', p.created_at / 1000, 'unixepoch', 'localtime') AS y FROM photos p
       WHERE ${AVAILABLE} AND p.created_at IS NOT NULL ORDER BY y DESC`,
      [],
    );
    return rows.map((r) => Number(r.y)).filter(Number.isFinite);
  }

  getPhoto(id: number): Promise<PhotoRecord | null> {
    return this.firstPhoto(`SELECT ${PHOTO_COLUMNS} FROM photos p WHERE p.id = ?`, [id]);
  }

  getPhotoByAssetId(assetId: string): Promise<PhotoRecord | null> {
    return this.firstPhoto(`SELECT ${PHOTO_COLUMNS} FROM photos p WHERE p.asset_id = ?`, [assetId]);
  }

  async setFavorite(id: number, isFavorite: boolean): Promise<void> {
    await this.db.runAsync('UPDATE photos SET is_favorite = ? WHERE id = ?', [isFavorite ? 1 : 0, id]);
  }

  async setFavorites(ids: number[], isFavorite: boolean): Promise<void> {
    if (!ids.length) return;
    await this.db.withTransactionAsync(async () => {
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        await this.db.runAsync(`UPDATE photos SET is_favorite = ? WHERE id IN (${placeholders(chunk.length)})`, [isFavorite ? 1 : 0, ...chunk]);
      }
    });
  }

  // ── 品質チェック ──

  async getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]> {
    const rows = await this.db.getAllAsync<PhotoRow>(
      `SELECT ${PHOTO_COLUMNS} FROM photos p
       LEFT JOIN ai_analyses a ON a.photo_id = p.id AND a.analysis_type = 'quality'
       WHERE ${AVAILABLE} AND p.media_type = 'image'
         AND (a.id IS NULL OR a.model_version <> ? OR a.status IN ('queued', 'running')
              OR COALESCE(a.photo_modified_at, -1) <> COALESCE(p.modified_at, -1))
       ${ORDER} LIMIT ?`,
      [modelVersion, limit],
    );
    return rows.map(toPhoto);
  }

  async saveAnalysis(r: AnalysisRecord): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO ai_analyses (photo_id, analysis_type, status, result_json, labels, score, model_name, model_version,
         photo_modified_at, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(photo_id, analysis_type) DO UPDATE SET status = excluded.status, result_json = excluded.result_json,
         labels = excluded.labels, score = excluded.score, model_name = excluded.model_name, model_version = excluded.model_version,
         photo_modified_at = excluded.photo_modified_at, error = excluded.error, updated_at = excluded.updated_at`,
      [
        r.photoId,
        r.analysisType,
        r.status,
        r.result ? JSON.stringify(r.result) : null,
        r.result ? encodeLabels(r.result.labels) : null,
        r.result ? r.result.score : null,
        r.modelName,
        r.modelVersion,
        r.photoModifiedAt,
        r.error,
        r.updatedAt,
        r.updatedAt,
      ],
    );
  }

  async getAnalysis(photoId: number): Promise<AnalysisRecord | null> {
    const row = await this.db.getFirstAsync<AnalysisRow>(
      `SELECT photo_id, analysis_type, status, result_json, model_name, model_version, photo_modified_at, error, updated_at
       FROM ai_analyses WHERE photo_id = ? AND analysis_type = 'quality'`,
      [photoId],
    );
    if (!row) return null;
    return {
      photoId: row.photo_id,
      analysisType: row.analysis_type,
      status: row.status,
      result: row.result_json ? JSON.parse(row.result_json) : null,
      modelName: row.model_name,
      modelVersion: row.model_version,
      photoModifiedAt: row.photo_modified_at,
      error: row.error,
      updatedAt: row.updated_at,
    };
  }

  /** 今の版で、写真が編集されていない解析結果 */
  private static readonly CURRENT_ANALYSIS = `FROM ai_analyses a JOIN photos p ON p.id = a.photo_id
      WHERE p.availability = 'available' AND p.media_type = 'image' AND a.analysis_type = 'quality' AND a.model_version = ?
        AND COALESCE(a.photo_modified_at, -1) = COALESCE(p.modified_at, -1)`;

  async getAnalysisStats(modelVersion: string): Promise<AnalysisStats> {
    const total =
      (await this.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM photos WHERE availability = 'available' AND media_type = 'image'", []))?.n ??
      0;
    const current = SqlDatabase.CURRENT_ANALYSIS;
    const rows = await this.db.getAllAsync<{ status: string; n: number }>(`SELECT a.status AS status, COUNT(*) AS n ${current} GROUP BY a.status`, [
      modelVersion,
    ]);
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    const byLabel = EMPTY_LABEL_COUNTS();
    for (const label of Object.keys(byLabel) as QualityLabel[]) {
      byLabel[label] =
        (await this.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n ${current} AND a.status = 'completed' AND a.labels LIKE ?`, [
          modelVersion,
          `%,${label},%`,
        ]))?.n ?? 0;
    }
    return { total, completed: byStatus.completed ?? 0, failed: byStatus.failed ?? 0, byLabel };
  }

  async clearFailedAnalyses(): Promise<number> {
    const r = await this.db.runAsync("DELETE FROM ai_analyses WHERE status = 'failed'", []);
    return r.changes;
  }

  // ── 似ている写真 ──

  async getAnalyzedPhotos(modelVersion: string): Promise<AnalyzedPhoto[]> {
    const rows = await this.db.getAllAsync<{ photo_id: number; created_at: number | null; result_json: string; score: number }>(
      `SELECT a.photo_id, p.created_at, a.result_json, a.score ${SqlDatabase.CURRENT_ANALYSIS} AND a.status = 'completed' ORDER BY a.photo_id`,
      [modelVersion],
    );
    return rows.map((r) => ({ photoId: r.photo_id, createdAt: r.created_at, score: r.score, dHash: (JSON.parse(r.result_json) as { dHash: string }).dHash }));
  }

  async replaceSimilarGroups(groups: SimilarGroup[], now: number): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.execAsync('DELETE FROM photo_group_items; DELETE FROM photo_groups;');
      for (const g of groups) {
        const { lastInsertRowId } = await this.db.runAsync('INSERT INTO photo_groups (group_type, created_at) VALUES (?, ?)', [g.type, now]);
        for (const it of g.items) {
          await this.db.runAsync('INSERT INTO photo_group_items (group_id, photo_id, score, is_recommended_best) VALUES (?, ?, ?, ?)', [
            lastInsertRowId,
            it.photoId,
            it.score,
            it.isBest ? 1 : 0,
          ]);
        }
      }
    });
  }

  /** 参照できる写真が2枚以上あるグループ（グループ内のいちばん新しい写真の日時で並べる） */
  private static readonly LIVE_GROUPS = `SELECT g.id, g.group_type, COUNT(*) AS n, MAX(COALESCE(p.created_at, 0)) AS newest
      FROM photo_groups g JOIN photo_group_items gi ON gi.group_id = g.id JOIN photos p ON p.id = gi.photo_id
      WHERE p.availability = 'available' GROUP BY g.id HAVING COUNT(*) >= 2`;

  async listGroups(limit: number, offset: number): Promise<GroupSummary[]> {
    const groups = await this.db.getAllAsync<{ id: number; group_type: 'similar' | 'burst'; n: number }>(
      `${SqlDatabase.LIVE_GROUPS} ORDER BY newest DESC, g.id DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    const out: GroupSummary[] = [];
    for (const g of groups) {
      const members = await this.getGroupMembers(g.id);
      out.push({
        id: g.id,
        type: g.group_type,
        count: g.n,
        best: members.find((m) => m.isBest)?.photo ?? null,
        preview: members.slice(0, 5).map((m) => m.photo),
      });
    }
    return out;
  }

  async countGroups(): Promise<number> {
    return (await this.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM (${SqlDatabase.LIVE_GROUPS})`, []))?.n ?? 0;
  }

  async getGroupMembers(groupId: number): Promise<GroupMember[]> {
    const rows = await this.db.getAllAsync<PhotoRow & { score: number; is_best: number }>(
      `SELECT ${PHOTO_COLUMNS}, gi.score AS score, gi.is_recommended_best AS is_best
       FROM photo_group_items gi JOIN photos p ON p.id = gi.photo_id
       WHERE gi.group_id = ? AND ${AVAILABLE} ORDER BY gi.is_recommended_best DESC, COALESCE(p.created_at, 0), p.id`,
      [groupId],
    );
    return rows.map((r) => ({ photo: toPhoto(r), score: r.score, isBest: r.is_best === 1 }));
  }

  async getGroupForPhoto(photoId: number): Promise<PhotoGroupInfo | null> {
    const row = await this.db.getFirstAsync<{ group_id: number; group_type: 'similar' | 'burst'; is_best: number }>(
      `SELECT gi.group_id, g.group_type, gi.is_recommended_best AS is_best FROM photo_group_items gi JOIN photo_groups g ON g.id = gi.group_id
       WHERE gi.photo_id = ?`,
      [photoId],
    );
    if (!row) return null;
    const members = await this.getGroupMembers(row.group_id);
    if (members.length < 2) return null;
    return {
      groupId: row.group_id,
      type: row.group_type,
      count: members.length,
      isBest: row.is_best === 1,
      bestPhotoId: members.find((m) => m.isBest)?.photo.id ?? null,
    };
  }

  // ── アルバム ──

  async listAlbums(): Promise<AlbumSummary[]> {
    const rows = await this.db.getAllAsync<{ id: number; title: string; created_at: number; updated_at: number; n: number; cover_id: number | null }>(
      `SELECT al.id, al.title, al.created_at, al.updated_at,
         (SELECT COUNT(*) FROM album_photos ap JOIN photos p ON p.id = ap.photo_id WHERE ap.album_id = al.id AND ${AVAILABLE}) AS n,
         (SELECT p.id FROM album_photos ap JOIN photos p ON p.id = ap.photo_id WHERE ap.album_id = al.id AND ${AVAILABLE} ${ORDER} LIMIT 1) AS cover_id
       FROM albums al ORDER BY al.updated_at DESC, al.id DESC`,
      [],
    );
    const out: AlbumSummary[] = [];
    for (const r of rows) {
      out.push({
        id: r.id,
        title: r.title,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        count: r.n,
        cover: r.cover_id != null ? await this.getPhoto(r.cover_id) : null,
      });
    }
    return out;
  }

  async createAlbum(title: string, now: number): Promise<number> {
    const r = await this.db.runAsync('INSERT INTO albums (title, created_at, updated_at) VALUES (?, ?, ?)', [title, now, now]);
    return r.lastInsertRowId;
  }

  async renameAlbum(id: number, title: string, now: number): Promise<void> {
    await this.db.runAsync('UPDATE albums SET title = ?, updated_at = ? WHERE id = ?', [title, now, id]);
  }

  async deleteAlbum(id: number): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM album_photos WHERE album_id = ?', [id]);
      await this.db.runAsync('DELETE FROM albums WHERE id = ?', [id]);
    });
  }

  async getAlbumIdsForPhoto(photoId: number): Promise<number[]> {
    const rows = await this.db.getAllAsync<{ album_id: number }>('SELECT album_id FROM album_photos WHERE photo_id = ? ORDER BY album_id', [photoId]);
    return rows.map((r) => r.album_id);
  }

  async setPhotoInAlbum(albumId: number, photoId: number, inAlbum: boolean, now: number): Promise<void> {
    if (inAlbum) {
      await this.db.runAsync(
        `INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order, added_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM album_photos WHERE album_id = ?), ?)`,
        [albumId, photoId, albumId, now],
      );
    } else {
      await this.db.runAsync('DELETE FROM album_photos WHERE album_id = ? AND photo_id = ?', [albumId, photoId]);
    }
    await this.db.runAsync('UPDATE albums SET updated_at = ? WHERE id = ?', [now, albumId]);
  }

  async addPhotosToAlbum(albumId: number, photoIds: number[], now: number): Promise<number> {
    let added = 0;
    if (!photoIds.length) return 0;
    await this.db.withTransactionAsync(async () => {
      const exists = await this.db.getFirstAsync<{ id: number }>('SELECT id FROM albums WHERE id = ?', [albumId]);
      if (!exists) return;
      let order = (await this.db.getFirstAsync<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM album_photos WHERE album_id = ?', [albumId]))?.m ?? 0;
      for (const photoId of photoIds) {
        const r = await this.db.runAsync(
          'INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order, added_at) SELECT ?, id, ?, ? FROM photos WHERE id = ?',
          [albumId, order + 1, now, photoId],
        );
        if (r.changes > 0) {
          added++;
          order++;
        }
      }
      await this.db.runAsync('UPDATE albums SET updated_at = ? WHERE id = ?', [now, albumId]);
    });
    return added;
  }

  async removePhotosFromAlbum(albumId: number, photoIds: number[], now: number): Promise<number> {
    let removed = 0;
    if (!photoIds.length) return 0;
    await this.db.withTransactionAsync(async () => {
      for (let i = 0; i < photoIds.length; i += 500) {
        const chunk = photoIds.slice(i, i + 500);
        const r = await this.db.runAsync(`DELETE FROM album_photos WHERE album_id = ? AND photo_id IN (${placeholders(chunk.length)})`, [albumId, ...chunk]);
        removed += r.changes;
      }
      await this.db.runAsync('UPDATE albums SET updated_at = ? WHERE id = ?', [now, albumId]);
    });
    return removed;
  }

  async getAlbumPhotoIds(albumId: number): Promise<number[]> {
    const rows = await this.db.getAllAsync<{ photo_id: number }>('SELECT photo_id FROM album_photos WHERE album_id = ? ORDER BY photo_id', [albumId]);
    return rows.map((r) => r.photo_id);
  }

  // ── 子ども ──

  async listChildren(): Promise<ChildSummary[]> {
    const rows = await this.db.getAllAsync<{ id: number; display_name: string; birthday: string | null; n: number; cover_id: number | null }>(
      `SELECT c.id, c.display_name, c.birthday,
         (SELECT COUNT(*) FROM photo_children pc JOIN photos p ON p.id = pc.photo_id WHERE pc.child_id = c.id AND ${AVAILABLE}) AS n,
         (SELECT p.id FROM photo_children pc JOIN photos p ON p.id = pc.photo_id WHERE pc.child_id = c.id AND ${AVAILABLE} ${ORDER} LIMIT 1) AS cover_id
       FROM children c ORDER BY c.birthday IS NULL, c.birthday, c.id`,
      [],
    );
    const out: ChildSummary[] = [];
    for (const r of rows) {
      out.push({
        id: r.id,
        displayName: r.display_name,
        birthday: r.birthday,
        count: r.n,
        cover: r.cover_id != null ? await this.getPhoto(r.cover_id) : null,
      });
    }
    return out;
  }

  async saveChild(child: Omit<Child, 'id'> & { id?: number }, now: number): Promise<number> {
    if (child.id != null) {
      await this.db.runAsync('UPDATE children SET display_name = ?, birthday = ?, updated_at = ? WHERE id = ?', [
        child.displayName,
        child.birthday,
        now,
        child.id,
      ]);
      return child.id;
    }
    const r = await this.db.runAsync('INSERT INTO children (display_name, birthday, created_at, updated_at) VALUES (?, ?, ?, ?)', [
      child.displayName,
      child.birthday,
      now,
      now,
    ]);
    return r.lastInsertRowId;
  }

  async deleteChild(id: number): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM photo_children WHERE child_id = ?', [id]);
      await this.db.runAsync('DELETE FROM children WHERE id = ?', [id]);
    });
  }

  async getChildIdsForPhoto(photoId: number): Promise<number[]> {
    const rows = await this.db.getAllAsync<{ child_id: number }>('SELECT child_id FROM photo_children WHERE photo_id = ? ORDER BY child_id', [photoId]);
    return rows.map((r) => r.child_id);
  }

  async setPhotoChild(childId: number, photoId: number, on: boolean, now: number): Promise<void> {
    if (on) {
      await this.db.runAsync('INSERT OR IGNORE INTO photo_children (photo_id, child_id, added_at) VALUES (?, ?, ?)', [photoId, childId, now]);
    } else {
      await this.db.runAsync('DELETE FROM photo_children WHERE photo_id = ? AND child_id = ?', [photoId, childId]);
    }
  }

  // ── 設定 ──

  async getSetting(key: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key]);
    return row?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [key, value, Date.now()],
    );
  }

  async resetAll(): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.execAsync(
        `DELETE FROM photo_group_items; DELETE FROM photo_groups; DELETE FROM album_photos; DELETE FROM albums;
         DELETE FROM photo_children; DELETE FROM children; DELETE FROM ai_analyses; DELETE FROM photos; DELETE FROM app_settings;`,
      );
    });
  }
}
