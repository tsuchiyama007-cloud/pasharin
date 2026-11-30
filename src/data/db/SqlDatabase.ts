/**
 * SQLite 版の DB（スマホアプリ版）。
 * SQL の実行部分は SqlExecutor として外から渡す：
 * - アプリ：expo-sqlite の SQLiteDatabase（そのまま渡せる）
 * - テスト：Node.js の node:sqlite をつないだもの（__tests__/helpers/nodeSqlite.ts）
 */
import type { AnalysisRecord, Availability, LibraryPhoto, Platform, PhotoFilter, PhotoRecord, QualityLabel } from '../../domain/types';
import { EMPTY_LABEL_COUNTS, type AnalysisStats, type AppDatabase, type ListOptions, type UpsertResult } from './AppDatabase';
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

/** 新しい順。撮影日時が分からない写真は最後 */
const ORDER = 'ORDER BY COALESCE(p.created_at, 0) DESC, p.id DESC';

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

function filterSql(filter: PhotoFilter): { join: string; where: string; params: Param[] } {
  const base = "p.availability = 'available'";
  switch (filter.kind) {
    case 'all':
      return { join: '', where: base, params: [] };
    case 'favorites':
      return { join: '', where: `${base} AND p.is_favorite = 1`, params: [] };
    case 'quality':
      return {
        join: "JOIN ai_analyses a ON a.photo_id = p.id AND a.analysis_type = 'quality' AND a.status = 'completed'",
        where: `${base} AND a.labels LIKE ?`,
        params: [`%,${filter.label},%`],
      };
  }
}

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

  async upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult> {
    let inserted = 0;
    let updated = 0;
    if (photos.length === 0) return { inserted, updated };
    await this.db.withTransactionAsync(async () => {
      for (const ph of photos) {
        const existing = await this.db.getFirstAsync<{ id: number }>('SELECT id FROM photos WHERE asset_id = ?', [ph.assetId]);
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
        if (existing) {
          await this.db.runAsync(
            `UPDATE photos SET platform = ?, media_type = ?, filename = ?, created_at = ?, modified_at = ?, width = ?, height = ?,
               duration_ms = ?, is_os_favorite_cache = ?, availability = 'available', seen_run = ?, last_synced_at = ? WHERE id = ?`,
            [...values, existing.id],
          );
          updated++;
        } else {
          await this.db.runAsync(
            `INSERT INTO photos (platform, media_type, filename, created_at, modified_at, width, height, duration_ms,
               is_os_favorite_cache, seen_run, last_synced_at, asset_id, availability) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available')`,
            [...values, ph.assetId],
          );
          inserted++;
        }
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
    const rows = await this.db.getAllAsync<PhotoRow>(`SELECT ${PHOTO_COLUMNS} FROM photos p ${f.join} WHERE ${f.where} ${ORDER} LIMIT ? OFFSET ?`, [
      ...f.params,
      limit,
      offset,
    ]);
    return rows.map(toPhoto);
  }

  async countPhotos(filter: PhotoFilter): Promise<number> {
    const f = filterSql(filter);
    const row = await this.db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM photos p ${f.join} WHERE ${f.where}`, f.params);
    return row?.n ?? 0;
  }

  async getPhoto(id: number): Promise<PhotoRecord | null> {
    const row = await this.db.getFirstAsync<PhotoRow>(`SELECT ${PHOTO_COLUMNS} FROM photos p WHERE p.id = ?`, [id]);
    return row ? toPhoto(row) : null;
  }

  async getPhotoByAssetId(assetId: string): Promise<PhotoRecord | null> {
    const row = await this.db.getFirstAsync<PhotoRow>(`SELECT ${PHOTO_COLUMNS} FROM photos p WHERE p.asset_id = ?`, [assetId]);
    return row ? toPhoto(row) : null;
  }

  async setFavorite(id: number, isFavorite: boolean): Promise<void> {
    await this.db.runAsync('UPDATE photos SET is_favorite = ? WHERE id = ?', [isFavorite ? 1 : 0, id]);
  }

  async getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]> {
    const rows = await this.db.getAllAsync<PhotoRow>(
      `SELECT ${PHOTO_COLUMNS} FROM photos p
       LEFT JOIN ai_analyses a ON a.photo_id = p.id AND a.analysis_type = 'quality'
       WHERE p.availability = 'available' AND p.media_type = 'image'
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

  async getAnalysisStats(modelVersion: string): Promise<AnalysisStats> {
    const total =
      (await this.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM photos WHERE availability = 'available' AND media_type = 'image'", []))?.n ??
      0;
    const current = `FROM ai_analyses a JOIN photos p ON p.id = a.photo_id
      WHERE p.availability = 'available' AND p.media_type = 'image' AND a.analysis_type = 'quality' AND a.model_version = ?
        AND COALESCE(a.photo_modified_at, -1) = COALESCE(p.modified_at, -1)`;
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
      await this.db.execAsync('DELETE FROM ai_analyses; DELETE FROM photos; DELETE FROM app_settings;');
    });
  }
}
