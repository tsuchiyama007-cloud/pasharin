/**
 * DB のスキーマ（表の形）と、その変更履歴。
 *
 * ルール（TECHNICAL_DESIGN 6.2「スキーマ変更で既存データを失わない」）
 * - 一度リリースした版の SQL は書き換えない。変更は新しい版を末尾に足す
 * - 表や列を消すときは、データを移してから
 *
 * MVP では photos / ai_analyses / app_settings だけを作る。
 * 子ども・人物・イベント・アルバムなどの表は、その機能を作るときに版を足して追加する（SPEC_NOTES.md 参照）。
 */
export interface Migration {
  version: number;
  description: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: '写真の参照情報・品質チェック結果・設定',
    sql: `
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  media_type TEXT NOT NULL,
  filename TEXT,
  created_at INTEGER,
  modified_at INTEGER,
  width INTEGER,
  height INTEGER,
  duration_ms INTEGER,
  is_os_favorite_cache INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  availability TEXT NOT NULL DEFAULT 'available',
  seen_run INTEGER NOT NULL DEFAULT 0,
  last_synced_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_photos_asset_id ON photos(asset_id);
CREATE INDEX IF NOT EXISTS idx_photos_created_at ON photos(created_at);
CREATE INDEX IF NOT EXISTS idx_photos_availability ON photos(availability);

CREATE TABLE IF NOT EXISTS ai_analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  analysis_type TEXT NOT NULL,
  status TEXT NOT NULL,
  result_json TEXT,
  labels TEXT,
  score INTEGER,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  photo_modified_at INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_analyses_photo_type ON ai_analyses(photo_id, analysis_type);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
