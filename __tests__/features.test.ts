import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';

import { MemoryDatabase } from '../src/data/db/MemoryDatabase';
import { DEMO_PHOTOS } from '../src/data/photos/demoPhotos';
import { ageAt, formatAge, formatBirthday, parseBirthday } from '../src/domain/age';
import { QUALITY_MODEL_NAME, QUALITY_MODEL_VERSION, analyzeQuality, rgbaToGray } from '../src/domain/quality';
import { SIMILARITY, groupSimilarPhotos, groupingSignature, type AnalyzedPhoto } from '../src/domain/similarity';
import { GroupingService } from '../src/services/GroupingService';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

describe('年齢・月齢', () => {
  test('誕生日の入力をそろえる', () => {
    expect(parseBirthday('2024-05-05')).toBe('2024-05-05');
    expect(parseBirthday('2024/5/5')).toBe('2024-05-05');
    expect(parseBirthday('2024年5月5日')).toBe('2024-05-05');
    expect(parseBirthday('20240505')).toBe('2024-05-05');
    expect(parseBirthday(' 2024.12.31 ')).toBe('2024-12-31');
    expect(parseBirthday('2023-02-29')).toBeNull();
    expect(parseBirthday('2024-13-01')).toBeNull();
    expect(parseBirthday('きのう')).toBeNull();
    expect(parseBirthday('')).toBeNull();
  });

  test('撮影日の年齢', () => {
    const b = '2024-05-05';
    expect(formatAge(ageAt(b, at(2024, 5, 5)))).toBe('生後0日');
    expect(formatAge(ageAt(b, at(2024, 5, 17)))).toBe('生後12日');
    expect(formatAge(ageAt(b, at(2024, 6, 4)))).toBe('生後30日');
    expect(formatAge(ageAt(b, at(2024, 6, 5)))).toBe('生後1か月');
    expect(formatAge(ageAt(b, at(2025, 5, 4)))).toBe('生後11か月');
    expect(formatAge(ageAt(b, at(2025, 5, 5)))).toBe('1歳');
    expect(formatAge(ageAt(b, at(2026, 8, 20)))).toBe('2歳3か月');
    expect(ageAt(b, at(2024, 5, 4))).toBeNull(); // 生まれる前
    expect(formatAge(null)).toBeNull();
    expect(ageAt('2024-01-31', at(2024, 2, 29))).toMatchObject({ totalMonths: 0, days: 29 });
    expect(formatBirthday('2024-05-05')).toBe('2024年5月5日');
  });
});

const hash = (bits: string) => BigInt('0b' + bits.padStart(64, '0')).toString(16).padStart(16, '0');
const p = (photoId: number, createdAt: number | null, dHash: string, score = 50): AnalyzedPhoto => ({ photoId, createdAt, dHash, score });

describe('似ている写真のグループ分け', () => {
  const A = hash('1'.repeat(32));
  const A2 = hash('1'.repeat(30)); // A と 2 ビット違い
  const B = hash('10'.repeat(32)); // A と大きく違う

  test('撮影が近くて見た目も近い写真をまとめ、点数が最も高い写真をおすすめにする', () => {
    const groups = groupSimilarPhotos([p(1, 0, A, 40), p(2, 1000, A2, 80), p(3, 2000, A, 60), p(4, 3000, B), p(5, 3500, B, 10)]);
    expect(groups).toEqual([
      { type: 'burst', items: [ { photoId: 1, score: 40, isBest: false }, { photoId: 2, score: 80, isBest: true }, { photoId: 3, score: 60, isBest: false } ] },
      { type: 'burst', items: [ { photoId: 4, score: 50, isBest: true }, { photoId: 5, score: 10, isBest: false } ] },
    ]);
  });

  test('時間が離れていれば別。間隔が開いていれば「連写」ではなく「似ている写真」。1枚だけは作らない', () => {
    const gap = SIMILARITY.MAX_GAP_MS + 1;
    expect(groupSimilarPhotos([p(1, 0, A), p(2, gap, A)])).toEqual([]);
    const g = groupSimilarPhotos([p(1, 0, A), p(2, 60_000, A)]);
    expect(g[0].type).toBe('similar');
    expect(groupSimilarPhotos([p(1, 0, A)])).toEqual([]);
  });

  test('同点なら後の写真をおすすめにする。撮影日時が不明・ハッシュが壊れた写真は対象外。順番に依存しない', () => {
    const g = groupSimilarPhotos([p(2, 1000, A, 70), p(1, 0, A, 70), p(3, null, A), p(4, 500, 'zz')]);
    expect(g).toHaveLength(1);
    expect(g[0].items.map((i) => [i.photoId, i.isBest])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  test('少しずつ変わる写真が、最初の写真と大きく離れるまでつながらない', () => {
    // 2ビットずつ変わる写真が10枚（隣とは近いが、最初と最後は20ビット違う）
    const drift = Array.from({ length: 10 }, (_, i) => p(i, i * 1000, hash('1'.repeat(64 - i * 2))));
    const groups = groupSimilarPhotos(drift);
    expect(Math.max(...groups.map((g) => g.items.length))).toBeLessThan(10);
  });

  test('目印は、解析結果が変わると変わる', () => {
    const a = [p(1, 0, A), p(2, 1, A)];
    expect(groupingSignature(a)).toBe(groupingSignature([...a]));
    expect(groupingSignature(a)).not.toBe(groupingSignature([p(1, 0, A), p(2, 1, B)]));
    expect(groupingSignature([])).toBe('0:0');
  });

  test('お試し写真：ブレた写真・暗い写真は、元の写真と同じグループになり、元の写真がおすすめ', () => {
    const analyzed = DEMO_PHOTOS.map((d, i) => {
      const raw = jpeg.decode(fs.readFileSync(path.join(__dirname, '../public/demo', d.file)), { useTArray: true });
      const r = analyzeQuality(rgbaToGray(raw.data, raw.width, raw.height));
      return { photoId: i, createdAt: d.createdAt, dHash: r.dHash, score: r.score };
    });
    const groups = groupSimilarPhotos(analyzed).map((g) => g.items.map((it) => `${DEMO_PHOTOS[it.photoId].file}${it.isBest ? '★' : ''}`));
    expect(groups).toEqual([
      ['2026-10-12_beach_01.jpg★', '2026-10-12_beach_02.jpg'],
      ['2026-11-23_cake_01.jpg★', '2026-11-23_cake_02.jpg'],
      ['2026-11-29_park_01.jpg★', '2026-11-29_park_02.jpg'],
    ]);
  });
});

describe('グループ分けの実行', () => {
  test('解析結果が変わったときだけ作り直す', async () => {
    const db = new MemoryDatabase();
    await db.upsertLibraryPhotos(
      'web',
      [1, 2].map((n) => ({ assetId: `a${n}`, mediaType: 'image' as const, createdAt: n * 1000, modifiedAt: 1, width: 1, height: 1, durationMs: null, isOsFavorite: false, filename: null })),
      1,
      1,
    );
    const ids = [(await db.getPhotoByAssetId('a1'))!.id, (await db.getPhotoByAssetId('a2'))!.id];
    for (const [i, id] of ids.entries()) {
      await db.saveAnalysis({
        photoId: id,
        analysisType: 'quality',
        status: 'completed',
        result: { score: 50 + i, labels: ['ok'], brightness: 100, sharpness: 100, contrast: 30, dHash: 'ffffffff00000000' },
        modelName: QUALITY_MODEL_NAME,
        modelVersion: QUALITY_MODEL_VERSION,
        photoModifiedAt: 1,
        error: null,
        updatedAt: 1,
      });
    }
    const spy = jest.spyOn(db, 'replaceSimilarGroups');
    const service = new GroupingService(db, () => 9);
    expect(await service.rebuildIfNeeded()).toBe(true);
    expect(await service.rebuildIfNeeded()).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
    const [g] = await db.listGroups(10, 0);
    expect(g).toMatchObject({ type: 'burst', count: 2 });
    expect(g.best!.id).toBe(ids[1]);
  });
});
