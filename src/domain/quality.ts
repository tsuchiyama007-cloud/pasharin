/**
 * 端末内の基本品質チェック（ブレ・ピンぼけの可能性、暗すぎ・明るすぎ）。
 * 外部の AI モデルは使わず、縮小画像の画素から計算する（MASTER_PROMPT 5.2 / TECHNICAL_DESIGN 7.1）。
 *
 * 判定はあくまで「可能性」。暗い夜景や、わざとぼかした写真もあるので、画面では候補として表示する。
 */
import type { QualityLabel, QualityResult } from './types';

/** 解析に使う縮小画像の長辺（px）。小さいほど速いが、判定が粗くなる */
export const ANALYSIS_SIZE = 512;

/** 解析ロジックの名前と版。しきい値などを変えたら版を上げると、必要な写真だけ解析し直される */
export const QUALITY_MODEL_NAME = 'basic-quality';
export const QUALITY_MODEL_VERSION = '1';

/** しきい値（ANALYSIS_SIZE の縮小画像に対する値） */
export const THRESHOLDS = {
  /** これより暗い（明るさの平均 0〜255）と「暗すぎるかも」 */
  dark: 50,
  /** これより明るいと「明るすぎるかも」（白っぽい背景のふつうの写真は 210〜225 くらいになるので、余裕を持たせる） */
  bright: 235,
  /** シャープさがこれより小さいと「ブレ・ピンぼけかも」 */
  blurry: 60,
  /** 真っ黒・真っ白など、模様がほとんどない画像はブレ判定をしない（コントラストがこれ未満） */
  flatContrast: 6,
} as const;

/** 1チャンネル（明るさだけ）の画像 */
export interface GrayImage {
  width: number;
  height: number;
  /** 0〜255 の明るさ。長さは width × height */
  data: Uint8Array;
}

/** RGBA（canvas の getImageData や JPEG デコード結果）を明るさだけの画像にする */
export function rgbaToGray(rgba: ArrayLike<number>, width: number, height: number): GrayImage {
  const n = width * height;
  if (rgba.length < n * 4) throw new Error(`画素数が足りません（${rgba.length} < ${n * 4}）`);
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    // ITU-R BT.601 の重み
    data[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { width, height, data };
}

/** 面積平均で縮小する（長辺を maxSide に）。すでに小さい場合はそのまま */
export function downscale(img: GrayImage, maxSide: number): GrayImage {
  const scale = Math.max(img.width, img.height) / maxSide;
  if (scale <= 1) return img;
  const w = Math.max(1, Math.round(img.width / scale));
  const h = Math.max(1, Math.round(img.height / scale));
  return resizeArea(img, w, h);
}

function resizeArea(img: GrayImage, w: number, h: number): GrayImage {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * img.height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / w));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * img.width;
        for (let xx = x0; xx < x1; xx++) sum += img.data[row + xx];
      }
      out[y * w + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return { width: w, height: h, data: out };
}

export function meanAndStd(img: GrayImage): { mean: number; std: number } {
  const n = img.data.length;
  if (n === 0) return { mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += img.data[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) sq += (img.data[i] - mean) ** 2;
  return { mean, std: Math.sqrt(sq / n) };
}

/** ラプラシアン（4近傍）の分散。輪郭がくっきりしているほど大きい */
export function laplacianVariance(img: GrayImage): number {
  const { width: w, height: h, data } = img;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sq = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      sum += v;
      sq += v * v;
      count++;
    }
  }
  const mean = sum / count;
  return sq / count - mean * mean;
}

/** 差分ハッシュ（dHash）。似た写真ほど、ビットの違い（ハミング距離）が小さくなる */
export function dHash(img: GrayImage): string {
  const small = resizeArea(img, 9, 8);
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) {
      const left = small.data[y * 9 + x];
      const right = small.data[y * 9 + x + 1];
      byte = (byte << 1) | (left > right ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** 2つの dHash のハミング距離（0〜64） */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) throw new Error('ハッシュの長さが違います');
  let d = 0;
  for (let i = 0; i < a.length; i += 2) {
    let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

/** 品質チェック本体 */
export function analyzeQuality(input: GrayImage): QualityResult {
  if (input.width <= 0 || input.height <= 0 || input.data.length !== input.width * input.height) {
    throw new Error('画像の大きさが正しくありません');
  }
  const img = downscale(input, ANALYSIS_SIZE);
  const { mean, std } = meanAndStd(img);
  const sharpness = laplacianVariance(img);

  const labels: QualityLabel[] = [];
  if (mean < THRESHOLDS.dark) labels.push('too_dark');
  if (mean > THRESHOLDS.bright) labels.push('too_bright');
  if (std >= THRESHOLDS.flatContrast && sharpness < THRESHOLDS.blurry) labels.push('maybe_blurry');
  if (labels.length === 0) labels.push('ok');

  // 点数：くっきりさ（最大60点）＋明るさのちょうどよさ（最大40点）
  const sharpPoints = 60 * clamp(Math.log10(1 + sharpness) / Math.log10(1 + THRESHOLDS.blurry * 8), 0, 1);
  // 明るさ 80〜200 は満点。そこから「暗すぎ」「明るすぎ」のしきい値に近づくほど減点
  const exposureGap = mean < 80 ? (80 - mean) / (80 - THRESHOLDS.dark / 2) : mean > 200 ? (mean - 200) / (THRESHOLDS.bright + 15 - 200) : 0;
  const exposurePoints = 40 * clamp(1 - exposureGap, 0, 1);
  const score = Math.round(clamp(sharpPoints + exposurePoints, 0, 100));

  return {
    score,
    labels,
    brightness: round1(mean),
    sharpness: round1(sharpness),
    contrast: round1(std),
    dHash: dHash(img),
  };
}

export const QUALITY_LABEL_TEXT: Record<QualityLabel, string> = {
  ok: '問題なし',
  maybe_blurry: 'ブレ・ピンぼけかも',
  too_dark: '暗すぎるかも',
  too_bright: '明るすぎるかも',
};
