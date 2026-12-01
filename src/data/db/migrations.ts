/**
 * DB のスキーマ（表の形）と、その変更履歴。
 *
 * ルール（TECHNICAL_DESIGN 6.2「スキーマ変更で既存データを失わない」）
 * - 一度リリースした版の SQL は書き換えない。変更は新しい版を末尾に足す
 * - 表や列を消すときは、データを移してから
 *
 * 版1：photos / ai_analyses / app_settings（MVP）
 * 版2：似ている写真（photo_groups / photo_group_items）、アルバム（albums / album_photos）、
 *      子ども（children / photo_children）、一覧を速く並べるための索引
 * 人物・イベントなどの表は、その機能を作るときに版を足して追加する（SPEC_NOTES.md 参照）。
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
  {
    version: 2,
    description: '似ている写真・アルバム・子ども・一覧の並び順の索引',
    sql: `
CREATE INDEX IF NOT EXISTS idx_photos_list_order ON photos(availability, COALESCE(created_at, 0) DESC, id DESC);

CREATE TABLE IF NOT EXISTS photo_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_type TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS photo_group_items (
  group_id INTEGER NOT NULL REFERENCES photo_groups(id) ON DELETE CASCADE,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  is_recommended_best INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, photo_id)
);
CREATE INDEX IF NOT EXISTS idx_photo_group_items_photo ON photo_group_items(photo_id);

CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS album_photos (
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (album_id, photo_id)
);
CREATE INDEX IF NOT EXISTS idx_album_photos_order ON album_photos(album_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_album_photos_photo ON album_photos(photo_id);

CREATE TABLE IF NOT EXISTS children (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL,
  birthday TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS photo_children (
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (photo_id, child_id)
);
CREATE INDEX IF NOT EXISTS idx_photo_children_child ON photo_children(child_id);
`,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
