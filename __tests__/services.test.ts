import { MemoryDatabase } from '../src/data/db/MemoryDatabase';
import type { PhotoRepository } from '../src/data/photos/PhotoRepository';
import { QUALITY_MODEL_VERSION, type GrayImage } from '../src/domain/quality';
import type { LibraryPhoto, PhotoPermissionState } from '../src/domain/types';
import { AnalysisRunner } from '../src/services/AnalysisRunner';
import { SYNC_PAGE_SIZE, SyncService, syncChanged } from '../src/services/SyncService';
import { libPhoto } from './helpers/fixtures';

/** テスト用の写真ライブラリ */
function fakeRepo(initial: LibraryPhoto[], permission: PhotoPermissionState = 'granted') {
  const state = { photos: [...initial], permission, pageCalls: 0 };
  const repo: PhotoRepository = {
    platform: 'android',
    getPermissionState: async () => state.permission,
    requestPermission: async () => state.permission,
    canChangeSelection: () => false,
    changeSelection: async () => {},
    getPhotos: async (cursor, limit) => {
      state.pageCalls++;
      const offset = cursor ? Number(cursor) : 0;
      const items = state.photos.slice(offset, offset + limit);
      return { items, nextCursor: offset + limit < state.photos.length ? String(offset + limit) : null };
    },
    getDisplayUri: (id) => (state.photos.some((p) => p.assetId === id) ? `uri://${id}` : null),
    watchLibraryChanges: () => () => {},
  };
  return { repo, state };
}

describe('同期', () => {
  test('何も変わっていない同期は「変化なし」（画面を読み直さない）', async () => {
    const { repo } = fakeRepo([libPhoto(), libPhoto()]);
    const sync = new SyncService(repo, new MemoryDatabase());
    expect(syncChanged(await sync.sync())).toBe(true);
    const again = await sync.sync();
    expect(again).toMatchObject({ inserted: 0, updated: 0, unavailable: 0 });
    expect(syncChanged(again)).toBe(false);
  });

  test('ページごとに読んで登録し、消えた写真は参照不可にする', async () => {
    const photos = Array.from({ length: SYNC_PAGE_SIZE * 2 + 5 }, () => libPhoto());
    const { repo, state } = fakeRepo(photos);
    const db = new MemoryDatabase();
    const sync = new SyncService(repo, db, () => 42);

    const first = await sync.sync();
    expect(first).toMatchObject({ status: 'synced', seen: photos.length, inserted: photos.length, unavailable: 0 });
    expect(state.pageCalls).toBe(3);
    expect(await db.countPhotos({ kind: 'all' })).toBe(photos.length);
    expect(await db.getSetting('sync.lastAt')).toBe('42');

    state.photos = photos.slice(1); // 1枚削除された
    const second = await sync.sync();
    expect(second).toMatchObject({ inserted: 0, unavailable: 1 });
    expect((await db.getPhotoByAssetId(photos[0].assetId))!.availability).toBe('missing');
  });

  test('一部だけ許可のときは、見えなくなった写真を「権限外」にする', async () => {
    const photos = [libPhoto(), libPhoto()];
    const { repo, state } = fakeRepo(photos);
    const db = new MemoryDatabase();
    const sync = new SyncService(repo, db);
    await sync.sync();
    state.permission = 'limited';
    state.photos = [photos[0]];
    await sync.sync();
    expect((await db.getPhotoByAssetId(photos[1].assetId))!.availability).toBe('permission_limited');
  });

  test('許可がないときは何もしない（DB も消さない）', async () => {
    const { repo, state } = fakeRepo([libPhoto()]);
    const db = new MemoryDatabase();
    const sync = new SyncService(repo, db);
    await sync.sync();
    state.permission = 'denied';
    expect(await sync.sync()).toMatchObject({ status: 'no_permission', permission: 'denied' });
    expect(await db.countPhotos({ kind: 'all' })).toBe(1);
  });

  test('同期中に呼ばれたら、終わったあと1回だけやり直す', async () => {
    const { repo, state } = fakeRepo([libPhoto()]);
    const sync = new SyncService(repo, new MemoryDatabase());
    const a = sync.sync();
    const b = sync.sync();
    const c = sync.sync();
    expect(b).toBe(a);
    expect(c).toBe(a);
    await a;
    expect(state.pageCalls).toBe(2);
  });
});

const grayOf = (kind: string): GrayImage => {
  const w = 64;
  const h = 48;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) {
    const x = i % w;
    const y = Math.floor(i / w);
    const on = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 1;
    data[i] = kind === 'dark' ? (on ? 40 : 5) : on ? 200 : 60;
  }
  return { width: w, height: h, data };
};

async function setup(photos: LibraryPhoto[], opts: Partial<ConstructorParameters<typeof AnalysisRunner>[0]> = {}) {
  const { repo } = fakeRepo(photos);
  const db = new MemoryDatabase();
  await new SyncService(repo, db).sync();
  const loadGray = jest.fn(async (uri: string, _size?: unknown) => {
    if (uri.includes('broken')) throw new Error('読み込み失敗');
    return grayOf(uri.includes('dark') ? 'dark' : 'ok');
  });
  const runner = new AnalysisRunner({ db, getUri: async (id: string) => repo.getDisplayUri(id), loadGray, yieldToUi: async () => {}, batchSize: 2, ...opts });
  return { db, runner, loadGray };
}

describe('解析の実行', () => {
  test('全部解析して保存し、終わったら done。失敗は failed として残る', async () => {
    const photos = [libPhoto({ assetId: 'a-ok' }), libPhoto({ assetId: 'b-dark' }), libPhoto({ assetId: 'c-broken' }), libPhoto({ assetId: 'd-video', mediaType: 'video' })];
    const { db, runner, loadGray } = await setup(photos);
    const states: string[] = [];
    runner.subscribe((s) => states.push(s.status));
    await runner.start();
    expect(runner.getState()).toMatchObject({ status: 'done', processed: 3 });
    expect(loadGray).toHaveBeenCalledTimes(3); // 動画は解析しない
    const stats = await db.getAnalysisStats(QUALITY_MODEL_VERSION);
    expect(stats).toMatchObject({ total: 3, completed: 2, failed: 1 });
    expect(stats.byLabel.too_dark).toBe(1);
    const broken = await db.getAnalysis((await db.getPhotoByAssetId('c-broken'))!.id);
    expect(broken).toMatchObject({ status: 'failed', error: '読み込み失敗' });
    expect(states[0]).toBe('running');

    // もう一度始めても、解析済みの写真は読み直さない
    await runner.start();
    expect(loadGray).toHaveBeenCalledTimes(3);
  });

  test('一時停止すると止まり、再開すると続きから解析する', async () => {
    const photos = Array.from({ length: 6 }, () => libPhoto());
    let runnerRef: AnalysisRunner | null = null;
    let count = 0;
    const { db, runner, loadGray } = await setup(photos, {
      yieldToUi: async () => {
        count++;
        if (count === 3) void runnerRef!.pause('テストで停止');
      },
    });
    runnerRef = runner;
    await runner.start();
    expect(runner.getState()).toMatchObject({ status: 'paused', pauseReason: 'テストで停止', processed: 3 });
    expect((await db.getAnalysisStats(QUALITY_MODEL_VERSION)).completed).toBe(3);

    await runner.start();
    expect(runner.getState().status).toBe('done');
    expect(loadGray).toHaveBeenCalledTimes(6);
  });

  test('ユーザーの操作中は、落ち着くまで次の写真に進まない', async () => {
    const order: string[] = [];
    const { runner } = await setup([libPhoto(), libPhoto()], {
      waitForIdle: async () => {
        order.push('wait');
      },
      loadGray: async () => {
        order.push('load');
        return grayOf('ok');
      },
    });
    await runner.start();
    expect(order).toEqual(['wait', 'load', 'wait', 'load']);
  });

  test('バッテリーが少ないなどの理由があれば、始めずに一時停止する', async () => {
    const { runner, loadGray } = await setup([libPhoto()], { shouldPause: async () => 'バッテリー残量が少ないため' });
    await runner.start();
    expect(runner.getState()).toMatchObject({ status: 'paused', pauseReason: 'バッテリー残量が少ないため' });
    expect(loadGray).not.toHaveBeenCalled();
  });

  test('参照できなくなった写真は失敗として記録し、止まらずに次へ進む', async () => {
    const photos = [libPhoto({ assetId: 'x' }), libPhoto({ assetId: 'y' })];
    const { repo, state } = fakeRepo(photos);
    const db = new MemoryDatabase();
    await new SyncService(repo, db).sync();
    state.photos = [photos[1]]; // x が消えた（同期前）
    const runner = new AnalysisRunner({ db, getUri: async (id: string) => repo.getDisplayUri(id), loadGray: async () => grayOf('ok'), yieldToUi: async () => {} });
    await runner.start();
    expect((await db.getAnalysis((await db.getPhotoByAssetId('x'))!.id))!.error).toBe('写真を参照できません');
    expect((await db.getAnalysis((await db.getPhotoByAssetId('y'))!.id))!.status).toBe('completed');
  });

  test('DB が使えないときは、理由を出して一時停止する', async () => {
    const db = new MemoryDatabase();
    db.getPhotosNeedingAnalysis = async () => {
      throw new Error('DB 故障');
    };
    const runner = new AnalysisRunner({ db, getUri: async () => null, loadGray: async () => grayOf('ok') });
    await runner.start();
    expect(runner.getState().status).toBe('paused');
    expect(runner.getState().pauseReason).toContain('DB 故障');
  });
});
