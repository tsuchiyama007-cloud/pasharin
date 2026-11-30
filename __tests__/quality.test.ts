import fs from 'node:fs';
import path from 'node:path';
// テストでは jpeg-js の本体（Node.js 用）で、お試し写真をそのまま読む
import jpeg from 'jpeg-js';

import { DEMO_PHOTOS } from '../src/data/photos/demoPhotos';
import {
  THRESHOLDS,
  analyzeQuality,
  dHash,
  downscale,
  hammingDistance,
  laplacianVariance,
  rgbaToGray,
  type GrayImage,
} from '../src/domain/quality';

const gray = (w: number, h: number, f: (x: number, y: number) => number): GrayImage => {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.max(0, Math.min(255, Math.round(f(x, y))));
  return { width: w, height: h, data };
};
const checker = (w: number, h: number, lo: number, hi: number, cell = 4) => gray(w, h, (x, y) => ((Math.floor(x / cell) + Math.floor(y / cell)) % 2 ? hi : lo));

describe('品質チェック（計算）', () => {
  test('RGBA を明るさに変換する', () => {
    const g = rgbaToGray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255], 3, 1);
    expect(Array.from(g.data)).toEqual([255, 0, 76]);
    expect(() => rgbaToGray([0, 0, 0], 1, 1)).toThrow();
  });

  test('縮小すると長辺がそろい、平均の明るさは変わらない', () => {
    const img = gray(1000, 500, () => 120);
    const small = downscale(img, 100);
    expect([small.width, small.height]).toEqual([100, 50]);
    expect(small.data.every((v) => v === 120)).toBe(true);
    expect(downscale(img, 2000)).toBe(img);
  });

  test('くっきりした模様はシャープさが大きく、なめらかな画像は小さい', () => {
    expect(laplacianVariance(checker(64, 64, 40, 220))).toBeGreaterThan(1000);
    expect(laplacianVariance(gray(64, 64, (x) => x * 2))).toBeLessThan(1);
    expect(laplacianVariance(gray(2, 2, () => 0))).toBe(0);
  });

  test('判定：くっきり・明るさふつう → 問題なし', () => {
    const r = analyzeQuality(checker(200, 150, 60, 200));
    expect(r.labels).toEqual(['ok']);
    expect(r.score).toBeGreaterThanOrEqual(80);
  });

  test('判定：暗い → 暗すぎるかも／明るい → 明るすぎるかも', () => {
    expect(analyzeQuality(checker(200, 150, 5, 60)).labels).toContain('too_dark');
    expect(analyzeQuality(checker(200, 150, 225, 255)).labels).toContain('too_bright');
  });

  test('判定：なめらか（輪郭がない）→ ブレ・ピンぼけかも。ただし真っ黒・真っ白は対象外', () => {
    const smooth = gray(200, 150, (x, y) => 128 + 60 * Math.sin(x / 25) * Math.cos(y / 25));
    expect(analyzeQuality(smooth).labels).toEqual(['maybe_blurry']);
    const flat = analyzeQuality(gray(200, 150, () => 128));
    expect(flat.contrast).toBeLessThan(THRESHOLDS.flatContrast);
    expect(flat.labels).toEqual(['ok']);
  });

  test('大きさがおかしい画像はエラー', () => {
    expect(() => analyzeQuality({ width: 2, height: 2, data: new Uint8Array(3) })).toThrow();
    expect(() => analyzeQuality({ width: 0, height: 0, data: new Uint8Array(0) })).toThrow();
  });

  test('dHash：同じ画像は距離0、明るさを変えただけなら近く、別の模様は遠い', () => {
    const a = gray(90, 80, (x, y) => (x * 3 + y) % 256);
    const brighter = gray(90, 80, (x, y) => ((x * 3 + y) % 256) * 0.8 + 30);
    const other = checker(90, 80, 0, 255, 10);
    expect(dHash(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(hammingDistance(dHash(a), dHash(a))).toBe(0);
    expect(hammingDistance(dHash(a), dHash(brighter))).toBeLessThanOrEqual(4);
    expect(hammingDistance(dHash(a), dHash(other))).toBeGreaterThan(10);
    expect(() => hammingDistance('00', '0000')).toThrow();
  });
});

describe('品質チェック（お試し写真）', () => {
  const expected = { ok: 'ok', blur: 'maybe_blurry', dark: 'too_dark', bright: 'too_bright' } as const;
  test.each(DEMO_PHOTOS.map((d) => [d.file, d.expect] as const))('%s → %s', (file, expect_) => {
    const raw = jpeg.decode(fs.readFileSync(path.join(__dirname, '../public/demo', file)), { useTArray: true });
    const r = analyzeQuality(rgbaToGray(raw.data, raw.width, raw.height));
    expect(r.labels).toEqual([expected[expect_]]);
  });

  test('ブレた写真は、元の写真と dHash が近い（似た写真として見つけられる）', () => {
    const load = (f: string) => {
      const raw = jpeg.decode(fs.readFileSync(path.join(__dirname, '../public/demo', f)), { useTArray: true });
      return analyzeQuality(rgbaToGray(raw.data, raw.width, raw.height));
    };
    const sharp = load('2026-11-29_park_01.jpg');
    const blurred = load('2026-11-29_park_02.jpg');
    const cake = load('2026-11-23_cake_01.jpg');
    expect(hammingDistance(sharp.dHash, blurred.dHash)).toBeLessThan(hammingDistance(sharp.dHash, cake.dHash));
  });
});
