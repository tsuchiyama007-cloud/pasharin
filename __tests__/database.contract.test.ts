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

  test('同期で変わっていない写真は「更新」に数えない（書き込みを減らす）', async () => {
    const a = libPhoto();
    const b = libPhoto();
    await db.upsertLibraryPhotos('ios', [a, b], 1, 1);
    expect(await db.upsertLibraryPhotos('ios', [a, b], 2, 2)).toEqual({ inserted: 0, updated: 0 });
    expect(await db.markUnseen(2, 'missing')).toBe(0); // 変わっていなくても「見つかった」印は付く
    expect((await db.getPhotoByAssetId(a.assetId))!.lastSyncedAt).toBe(2);
    expect(await db.upsertLibraryPhotos('ios', [{ ...a, modifiedAt: 999 }, b], 3, 3)).toEqual({ inserted: 0, updated: 1 });
  });

  test('検索：期間・お気に入り・判定・ファイル名、と年の一覧', async () => {
    const t = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
    const a = libPhoto({ createdAt: t(2025, 12, 24), filename: 'xmas_party.jpg' });
    const b = libPhoto({ createdAt: t(2026, 5, 5), filename: 'IMG_0505.JPG' });
    const c = libPhoto({ createdAt: t(2026, 11, 29), filename: 'park_100%.jpg' });
    await db.upsertLibraryPhotos('android', [a, b, c], 1, 1);
    const id = async (p: { assetId: string }) => (await db.getPhotoByAssetId(p.assetId))!.id;
    await db.setFavorite(await id(b), true);
    await db.saveAnalysis(analysis(await id(c), ['too_dark'], { photoModifiedAt: c.modifiedAt }));
    const search = async (criteria: object) =>
      (await db.listPhotos({ filter: { kind: 'search', criteria }, limit: 10, offset: 0 })).map((p) => p.filename);

    expect(await search({})).toEqual(['park_100%.jpg', 'IMG_0505.JPG', 'xmas_party.jpg']);
    expect(await search({ from: t(2026, 1, 1), to: t(2027, 1, 1) })).toEqual(['park_100%.jpg', 'IMG_0505.JPG']);
    expect(await search({ from: t(2026, 5, 1), to: t(2026, 6, 1) })).toEqual(['IMG_0505.JPG']);
    expect(await search({ favoritesOnly: true })).toEqual(['IMG_0505.JPG']);
    expect(await search({ label: 'too_dark' })).toEqual(['park_100%.jpg']);
    expect(await search({ text: 'img_' })).toEqual(['IMG_0505.JPG']);
    expect(await search({ text: '100%' })).toEqual(['park_100%.jpg']);
    expect(await search({ text: '_' })).toEqual(['park_100%.jpg', 'IMG_0505.JPG', 'xmas_party.jpg']);
    expect(await search({ text: 'k%1' })).toEqual([]); // % は「何でも」ではなく、文字として扱う
    expect(await search({ text: '  ' })).toHaveLength(3);
    expect(await db.countPhotos({ kind: 'search', criteria: { from: t(2026, 1, 1) } })).toBe(2);
    expect(await db.listYears()).toEqual([2026, 2025]);
  });

  test('アルバム：作成・追加・絞り込み・名前変更・削除（写真は消えない）', async () => {
    const photos = [libPhoto({ createdAt: 100 }), libPhoto({ createdAt: 300 }), libPhoto({ createdAt: 200 })];
    await db.upsertLibraryPhotos('ios', photos, 1, 1);
    const ids = await Promise.all(photos.map(async (p) => (await db.getPhotoByAssetId(p.assetId))!.id));
    const albumId = await db.createAlbum('はじめての公園', 10);
    const other = await db.createAlbum('運動会', 11);
    await db.setPhotoInAlbum(albumId, ids[0], true, 12);
    await db.setPhotoInAlbum(albumId, ids[1], true, 13);
    await db.setPhotoInAlbum(albumId, ids[1], true, 14); // 2回目は何もしない

    const albums = await db.listAlbums();
    expect(albums.map((a) => [a.title, a.count])).toEqual([
      ['はじめての公園', 2],
      ['運動会', 0],
    ]);
    expect(albums[0].cover!.id).toBe(ids[1]); // いちばん新しい写真が表紙
    expect(albums[1].cover).toBeNull();
    expect((await db.listPhotos({ filter: { kind: 'album', albumId }, limit: 10, offset: 0 })).map((p) => p.id)).toEqual([ids[1], ids[0]]);
    expect(await db.getAlbumIdsForPhoto(ids[1])).toEqual([albumId]);
    expect(await db.listPhotos({ filter: { kind: 'search', criteria: { text: '公園' } }, limit: 10, offset: 0 })).toHaveLength(2);
    expect(await db.countPhotos({ kind: 'search', criteria: { albumId } })).toBe(2);

    await db.setPhotoInAlbum(albumId, ids[0], false, 15);
    await db.renameAlbum(albumId, '公園', 16);
    expect((await db.listAlbums()).find((a) => a.id === albumId)).toMatchObject({ title: '公園', count: 1 });

    await db.deleteAlbum(albumId);
    expect((await db.listAlbums()).map((a) => a.id)).toEqual([other]);
    expect(await db.getAlbumIdsForPhoto(ids[1])).toEqual([]);
    expect(await db.countPhotos({ kind: 'all' })).toBe(3);
  });

  test('アルバムにまとめて追加・まとめて外す。まとめてお気に入り', async () => {
    const photos = Array.from({ length: 5 }, () => libPhoto());
    await db.upsertLibraryPhotos('ios', photos, 1, 1);
    const ids = await Promise.all(photos.map(async (p) => (await db.getPhotoByAssetId(p.assetId))!.id));
    const albumId = await db.createAlbum('運動会', 1);
    await db.setPhotoInAlbum(albumId, ids[0], true, 2);

    expect(await db.addPhotosToAlbum(albumId, [ids[0], ids[1], ids[2], 99999], 3)).toBe(2); // 入っていた写真・存在しない写真は数えない
    expect(await db.getAlbumPhotoIds(albumId)).toEqual([ids[0], ids[1], ids[2]].sort((a, b) => a - b));
    expect(await db.countPhotos({ kind: 'album', albumId })).toBe(3);
    expect(await db.addPhotosToAlbum(albumId, [], 4)).toBe(0);
    expect(await db.addPhotosToAlbum(424242, [ids[3]], 4)).toBe(0); // ないアルバム

    expect(await db.removePhotosFromAlbum(albumId, [ids[1], ids[4]], 5)).toBe(1);
    expect(await db.getAlbumPhotoIds(albumId)).toEqual([ids[0], ids[2]].sort((a, b) => a - b));
    expect(await db.countPhotos({ kind: 'all' })).toBe(5);

    await db.setFavorites([ids[1], ids[3], 99999], true);
    expect(await db.countPhotos({ kind: 'favorites' })).toBe(2);
    await db.setFavorites([ids[1]], false);
    expect((await db.listPhotos({ filter: { kind: 'favorites' }, limit: 10, offset: 0 })).map((p) => p.id)).toEqual([ids[3]]);
  });

  test('子ども：登録・更新・写真への紐づけ・絞り込み・削除（写真は消えない）', async () => {
    const photos = [libPhoto(), libPhoto()];
    await db.upsertLibraryPhotos('android', photos, 1, 1);
    const ids = await Promise.all(photos.map(async (p) => (await db.getPhotoByAssetId(p.assetId))!.id));
    const hana = await db.saveChild({ displayName: 'はな', birthday: '2024-05-05' }, 1);
    const sora = await db.saveChild({ displayName: 'そら', birthday: null }, 1);
    const ken = await db.saveChild({ displayName: 'けん', birthday: '2021-01-10' }, 1);
    await db.setPhotoChild(hana, ids[0], true, 2);
    await db.setPhotoChild(hana, ids[1], true, 2);
    await db.setPhotoChild(sora, ids[1], true, 2);

    const list = await db.listChildren();
    expect(list.map((c) => c.displayName)).toEqual(['けん', 'はな', 'そら']); // 年上から、誕生日なしは最後
    expect(list.find((c) => c.id === hana)).toMatchObject({ count: 2, birthday: '2024-05-05' });
    expect(await db.getChildIdsForPhoto(ids[1])).toEqual([hana, sora].sort((a, b) => a - b));
    expect(await db.countPhotos({ kind: 'child', childId: sora })).toBe(1);
    expect(await db.countPhotos({ kind: 'search', criteria: { text: 'はな' } })).toBe(2);
    expect(await db.countPhotos({ kind: 'search', criteria: { childId: hana, favoritesOnly: true } })).toBe(0);

    await db.saveChild({ id: sora, displayName: 'そらくん', birthday: '2026-01-01' }, 3);
    expect((await db.listChildren()).find((c) => c.id === sora)).toMatchObject({ displayName: 'そらくん', birthday: '2026-01-01' });
    await db.setPhotoChild(hana, ids[0], false, 4);
    expect(await db.countPhotos({ kind: 'child', childId: hana })).toBe(1);
    await db.deleteChild(hana);
    expect((await db.listChildren()).map((c) => c.id)).toEqual([ken, sora]);
    expect(await db.getChildIdsForPhoto(ids[1])).toEqual([sora]);
    expect(await db.countPhotos({ kind: 'all' })).toBe(2);
    expect(ken).toBeGreaterThan(0);
  });

  test('似ている写真：グループの保存・一覧・中身・写真から引く。参照不可で1枚になったグループは出さない', async () => {
    const photos = Array.from({ length: 5 }, (_, i) => libPhoto({ createdAt: 1000 + i }));
    await db.upsertLibraryPhotos('ios', photos, 1, 1);
    const ids = await Promise.all(photos.map(async (p) => (await db.getPhotoByAssetId(p.assetId))!.id));
    await db.replaceSimilarGroups(
      [
        { type: 'burst', items: [ { photoId: ids[0], score: 50, isBest: false }, { photoId: ids[1], score: 90, isBest: true }, { photoId: ids[2], score: 70, isBest: false } ] },
        { type: 'similar', items: [ { photoId: ids[3], score: 80, isBest: true }, { photoId: ids[4], score: 60, isBest: false } ] },
      ],
      5,
    );
    expect(await db.countGroups()).toBe(2);
    const groups = await db.listGroups(10, 0);
    expect(groups.map((g) => [g.type, g.count, g.best?.id])).toEqual([
      ['similar', 2, ids[3]],
      ['burst', 3, ids[1]],
    ]);
    expect(groups[1].preview.map((p) => p.id)).toEqual([ids[1], ids[0], ids[2]]); // おすすめが先頭
    const members = await db.getGroupMembers(groups[1].id);
    expect(members.map((m) => [m.photo.id, m.score, m.isBest])).toEqual([
      [ids[1], 90, true],
      [ids[0], 50, false],
      [ids[2], 70, false],
    ]);
    expect(await db.getGroupForPhoto(ids[2])).toEqual({ groupId: groups[1].id, type: 'burst', count: 3, isBest: false, bestPhotoId: ids[1] });
    expect(await db.countPhotos({ kind: 'group', groupId: groups[1].id })).toBe(3);

    // 1枚が削除されて、グループの残りが1枚になった
    await db.upsertLibraryPhotos('ios', photos.slice(0, 4), 2, 2);
    await db.markUnseen(2, 'missing');
    expect(await db.countGroups()).toBe(1);
    expect(await db.getGroupForPhoto(ids[3])).toBeNull();

    // 置き換えると前のグループは消える
    await db.replaceSimilarGroups([], 6);
    expect(await db.countGroups()).toBe(0);
  });

  test('グループ分けに使う、解析済みの写真', async () => {
    const a = libPhoto();
    const b = libPhoto();
    await db.upsertLibraryPhotos('ios', [a, b], 1, 1);
    const ida = (await db.getPhotoByAssetId(a.assetId))!.id;
    await db.saveAnalysis(analysis(ida, ['ok'], { photoModifiedAt: a.modifiedAt }));
    expect(await db.getAnalyzedPhotos(QUALITY_MODEL_VERSION)).toEqual([{ photoId: ida, createdAt: a.createdAt, dHash: '0000000000000000', score: 50 }]);
  });

  test('設定を保存でき、データ削除ですべて消える', async () => {
    expect(await db.getSetting('x')).toBeNull();
    await db.setSetting('x', '1');
    await db.setSetting('x', '2');
    expect(await db.getSetting('x')).toBe('2');
    await db.upsertLibraryPhotos('ios', [libPhoto()], 1, 1);
    await db.createAlbum('a', 1);
    await db.saveChild({ displayName: 'c', birthday: null }, 1);
    await db.resetAll();
    expect(await db.getSetting('x')).toBeNull();
    expect(await db.countPhotos({ kind: 'all' })).toBe(0);
    expect(await db.listAlbums()).toEqual([]);
    expect(await db.listChildren()).toEqual([]);
    expect(await db.countGroups()).toBe(0);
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

  test('アルバム・子ども・グループも保存と復元ができ、前の形式（版1）も読める', async () => {
    const a = new MemoryDatabase();
    const ph = [libPhoto(), libPhoto()];
    await a.upsertLibraryPhotos('web', ph, 1, 1);
    const ids = await Promise.all(ph.map(async (p) => (await a.getPhotoByAssetId(p.assetId))!.id));
    const album = await a.createAlbum('旅行', 1);
    await a.setPhotoInAlbum(album, ids[0], true, 2);
    const child = await a.saveChild({ displayName: 'はな', birthday: '2024-05-05' }, 1);
    await a.setPhotoChild(child, ids[1], true, 2);
    await a.replaceSimilarGroups([{ type: 'similar', items: ids.map((photoId, i) => ({ photoId, score: 10, isBest: i === 0 })) }], 3);

    const b = new MemoryDatabase();
    b.restore(JSON.parse(JSON.stringify(a.snapshot())));
    expect((await b.listAlbums())[0]).toMatchObject({ title: '旅行', count: 1 });
    expect(await b.getChildIdsForPhoto(ids[1])).toEqual([child]);
    expect(await b.countGroups()).toBe(1);
    const next = await b.createAlbum('次', 4);
    expect(next).not.toBe(album);

    const v1 = { version: 1, nextId: 3, photos: (a.snapshot().photos), analyses: [], settings: { k: 'v' } };
    const c = new MemoryDatabase();
    c.restore(JSON.parse(JSON.stringify(v1)));
    expect(await c.countPhotos({ kind: 'all' })).toBe(2);
    expect(await c.listAlbums()).toEqual([]);
  });

  test('変更のたびに保存の合図が来る', async () => {
    const onChange = jest.fn();
    const db = new MemoryDatabase(onChange);
    await db.setSetting('a', 'b');
    expect(onChange).toHaveBeenCalled();
  });
});
