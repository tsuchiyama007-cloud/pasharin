/**
 * DB の約束事のテスト。スマホアプリ版（SQLite）とブラウザ版（メモリ）の両方で同じ結果になることを確かめる。
 */
import type { AppDatabase } from '../src/data/db/AppDatabase';
import { MemoryDatabase } from '../src/data/db/MemoryDatabase';
import { SqlDatabase } from '../src/data/db/SqlDatabase';
import { QUALITY_MODEL_NAME, QUALITY_MODEL_VERSION } from '../src/domain/quality';
import type { AnalysisRecord, QualityLabel } from '../src/domain/types';
import { libPhoto } from './helpers/fixtures';
import { createNodeSqlite } from './helpers/nodeSqlite';

const implementations: [string, () => Promise<AppDatabase>][] = [
  ['SQLite（スマホアプリ版）', () => SqlDatabase.open(createNodeSqlite())],
  ['メモリ（ブラウザ版）', async () => new MemoryDatabase()],
];

const analysis = (photoId: number, labels: QualityLabel[], over: Partial<AnalysisRecord> = {}): AnalysisRecord => ({
  photoId,
  analysisType: 'quality',
  status: 'completed',
  result: { score: 50, labels, brightness: 100, sharpness: 100, contrast: 30, dHash: '0000000000000000' },
  modelName: QUALITY_MODEL_NAME,
  modelVersion: QUALITY_MODEL_VERSION,
  photoModifiedAt: null,
  error: null,
  updatedAt: 1,
  ...over,
});

describe.each(implementations)('%s', (_name, open) => {
  let db: AppDatabase;
  beforeEach(async () => {
    db = await open();
  });

  test('写真を登録すると、新しい順に読める（撮影日時が不明なものは最後）', async () => {
    const old = libPhoto({ createdAt: 1000 });
    const recent = libPhoto({ createdAt: 3000 });
    const unknown = libPhoto({ createdAt: null });
    const r = await db.upsertLibraryPhotos('android', [old, unknown, recent], 1, 5);
    expect(r).toEqual({ inserted: 3, updated: 0 });
    const list = await db.listPhotos({ filter: { kind: 'all' }, limit: 10, offset: 0 });
    expect(list.map((p) => p.assetId)).toEqual([recent.assetId, old.assetId, unknown.assetId]);
    expect(list[0]).toMatchObject({ platform: 'android', availability: 'available', isFavorite: false, lastSyncedAt: 5 });
    expect(await db.countPhotos({ kind: 'all' })).toBe(3);
  });

  test('ページごとに読める（大量の写真でも一度に全部読まない）', async () => {
    const photos = Array.from({ length: 25 }, (_, i) => libPhoto({ createdAt: 10_000 - i }));
    await db.upsertLibraryPhotos('ios', photos, 1, 1);
    const p1 = await db.listPhotos({ filter: { kind: 'all' }, limit: 10, offset: 0 });
    const p3 = await db.listPhotos({ filter: { kind: 'all' }, limit: 10, offset: 20 });
    expect(p1).toHaveLength(10);
    expect(p3.map((p) => p.assetId)).toEqual(photos.slice(20).map((p) => p.assetId));
  });

  test('同じ写真をもう一度登録すると更新になり、お気に入りは残る', async () => {
    const ph = libPhoto();
    await db.upsertLibraryPhotos('android', [ph], 1, 1);
    const saved = (await db.getPhotoByAssetId(ph.assetId))!;
    await db.setFavorite(saved.id, true);
    const r = await db.upsertLibraryPhotos('android', [{ ...ph, width: 100 }], 2, 2);
    expect(r).toEqual({ inserted: 0, updated: 1 });
    const again = (await db.getPhoto(saved.id))!;
    expect(again).toMatchObject({ id: saved.id, width: 100, isFavorite: true });
  });

  test('同期で見つからなかった写真は参照不可になり、戻ってくれば元に戻る', async () => {
    const a = libPhoto();
    const b = libPhoto();
    await db.upsertLibraryPhotos('android', [a, b], 1, 1);
    await db.upsertLibraryPhotos('android', [a], 2, 2);
    expect(await db.markUnseen(2, 'missing')).toBe(1);
    expect(await db.markUnseen(2, 'missing')).toBe(0);
    expect((await db.getPhotoByAssetId(b.assetId))!.availability).toBe('missing');
    expect(await db.countPhotos({ kind: 'all' })).toBe(1);

    const bId = (await db.getPhotoByAssetId(b.assetId))!.id;
    await db.setFavorite(bId, true);
    await db.upsertLibraryPhotos('android', [a, b], 3, 3);
    expect(await db.getPhoto(bId)).toMatchObject({ availability: 'available', isFavorite: true });
  });

  test('お気に入りで絞り込める', async () => {
    await db.upsertLibraryPhotos('ios', [libPhoto(), libPhoto(), libPhoto()], 1, 1);
    const [first] = await db.listPhotos({ filter: { kind: 'all' }, limit: 1, offset: 0 });
    await db.setFavorite(first.id, true);
    expect((await db.listPhotos({ filter: { kind: 'favorites' }, limit: 10, offset: 0 })).map((p) => p.id)).toEqual([first.id]);
    expect(await db.countPhotos({ kind: 'favorites' })).toBe(1);
    await db.setFavorite(first.id, false);
    expect(await db.countPhotos({ kind: 'favorites' })).toBe(0);
  });

  test('解析が必要な写真：未解析・版違い・写真が編集されたもの。動画と参照不可は対象外', async () => {
    const done = libPhoto({ modifiedAt: 10 });
    const edited = libPhoto({ modifiedAt: 20 });
    const oldVersion = libPhoto();
    const fresh = libPhoto();
    const failed = libPhoto();
    const video = libPhoto({ mediaType: 'video' });
    const gone = libPhoto();
    await db.upsertLibraryPhotos('android', [done, edited, oldVersion, fresh, failed, video, gone], 1, 1);
    await db.upsertLibraryPhotos('android', [done, edited, oldVersion, fresh, failed, video], 2, 2);
    await db.markUnseen(2, 'missing');
    const id = async (p: { assetId: string }) => (await db.getPhotoByAssetId(p.assetId))!.id;

    await db.saveAnalysis(analysis(await id(done), ['ok'], { photoModifiedAt: 10 }));
    await db.saveAnalysis(analysis(await id(edited), ['ok'], { photoModifiedAt: 19 }));
    await db.saveAnalysis(analysis(await id(oldVersion), ['ok'], { modelVersion: 'old', photoModifiedAt: oldVersion.modifiedAt }));
    await db.saveAnalysis(
      analysis(await id(failed), [], { status: 'failed', result: null, error: 'x', photoModifiedAt: failed.modifiedAt }),
    );

    const need = await db.getPhotosNeedingAnalysis(QUALITY_MODEL_VERSION, 50);
    expect(need.map((p) => p.assetId).sort()).toEqual([edited, oldVersion, fresh].map((p) => p.assetId).sort());
    expect(await db.getPhotosNeedingAnalysis(QUALITY_MODEL_VERSION, 1)).toHaveLength(1);

    // 失敗をクリアすると、もう一度対象になる
    expect(await db.clearFailedAnalyses()).toBe(1);
    expect((await db.getPhotosNeedingAnalysis(QUALITY_MODEL_VERSION, 50)).map((p) => p.assetId)).toContain(failed.assetId);
  });

  test('解析結果を保存・上書きでき、判定で絞り込める。集計も合う', async () => {
    const photos = [libPhoto(), libPhoto(), libPhoto(), libPhoto()];
    await db.upsertLibraryPhotos('ios', photos, 1, 1);
    const ids = await Promise.all(photos.map(async (p) => (await db.getPhotoByAssetId(p.assetId))!.id));
    const mod = (i: number) => photos[i].modifiedAt;
    await db.saveAnalysis(analysis(ids[0], ['too_dark', 'maybe_blurry'], { photoModifiedAt: mod(0) }));
    await db.saveAnalysis(analysis(ids[1], ['ok'], { photoModifiedAt: mod(1) }));
    await db.saveAnalysis(analysis(ids[2], ['maybe_blurry'], { photoModifiedAt: mod(2) }));
    await db.saveAnalysis(analysis(ids[2], ['too_bright'], { photoModifiedAt: mod(2), updatedAt: 9 })); // 上書き

    expect((await db.getAnalysis(ids[2]))!.result!.labels).toEqual(['too_bright']);
    expect(await db.getAnalysis(ids[3])).toBeNull();
    const blurry = await db.listPhotos({ filter: { kind: 'quality', label: 'maybe_blurry' }, limit: 10, offset: 0 });
    expect(blurry.map((p) => p.id)).toEqual([ids[0]]);
    expect(await db.countPhotos({ kind: 'quality', label: 'too_bright' })).toBe(1);

    const stats = await db.getAnalysisStats(QUALITY_MODEL_VERSION);
    expect(stats).toEqual({ total: 4, completed: 3, failed: 0, byLabel: { ok: 1, maybe_blurry: 1, too_dark: 1, too_bright: 1 } });
  });

  test('設定を保存でき、データ削除ですべて消える', async () => {
    expect(await db.getSetting('x')).toBeNull();
    await db.setSetting('x', '1');
    await db.setSetting('x', '2');
    expect(await db.getSetting('x')).toBe('2');
    await db.upsertLibraryPhotos('ios', [libPhoto()], 1, 1);
    await db.resetAll();
    expect(await db.getSetting('x')).toBeNull();
    expect(await db.countPhotos({ kind: 'all' })).toBe(0);
  });
});

describe('SQLite のスキーマ更新', () => {
  test('開き直してもデータが残り、スキーマの版が最新になる', async () => {
    const path = `${require('node:os').tmpdir()}/pasharin-test-${process.pid}-${Date.now()}.db`;
    const first = createNodeSqlite(path);
    const db1 = await SqlDatabase.open(first);
    await db1.upsertLibraryPhotos('android', [libPhoto({ assetId: 'keep-me' })], 1, 1);
    first.close();

    const second = createNodeSqlite(path);
    const db2 = await SqlDatabase.open(second);
    expect(await db2.getPhotoByAssetId('keep-me')).not.toBeNull();
    const v = await second.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    const { LATEST_SCHEMA_VERSION } = require('../src/data/db/migrations');
    expect(v!.user_version).toBe(LATEST_SCHEMA_VERSION);
    second.close();
    require('node:fs').rmSync(path, { force: true });
    require('node:fs').rmSync(`${path}-wal`, { force: true });
    require('node:fs').rmSync(`${path}-shm`, { force: true });
  });
});

describe('ブラウザ版の保存と復元', () => {
  test('snapshot から戻すと、お気に入りと解析結果が残る', async () => {
    const a = new MemoryDatabase();
    const ph = libPhoto();
    await a.upsertLibraryPhotos('web', [ph], 1, 1);
    const id = (await a.getPhotoByAssetId(ph.assetId))!.id;
    await a.setFavorite(id, true);
    await a.saveAnalysis(analysis(id, ['ok'], { photoModifiedAt: ph.modifiedAt }));
    const b = new MemoryDatabase();
    b.restore(JSON.parse(JSON.stringify(a.snapshot())));
    expect(await b.getPhoto(id)).toMatchObject({ isFavorite: true });
    expect((await b.getAnalysis(id))!.result!.labels).toEqual(['ok']);
    // 新しく登録した写真の番号がぶつからない
    await b.upsertLibraryPhotos('web', [libPhoto()], 2, 2);
    expect(await b.countPhotos({ kind: 'all' })).toBe(2);
  });

  test('変更のたびに保存の合図が来る', async () => {
    const onChange = jest.fn();
    const db = new MemoryDatabase(onChange);
    await db.setSetting('a', 'b');
    expect(onChange).toHaveBeenCalled();
  });
});
