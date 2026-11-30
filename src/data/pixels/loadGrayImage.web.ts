/**
 * ブラウザ版：写真を canvas に縮小して描き、明るさの画素を読む。
 * 画像はブラウザの中だけで扱い、どこにも送らない。
 */
import { ANALYSIS_SIZE, rgbaToGray, type GrayImage } from '../../domain/quality';

export async function loadGrayImage(uri: string, _size: { width: number | null; height: number | null }): Promise<GrayImage> {
  const img = new Image();
  img.decoding = 'async';
  img.src = uri;
  await img.decode();
  const scale = Math.min(1, ANALYSIS_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas を使えません');
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  return rgbaToGray(data, w, h);
}
