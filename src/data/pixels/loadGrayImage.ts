/**
 * スマホアプリ版：写真を解析用の小さな画像にして、明るさの画素を読む。
 * 元の写真は変更しない。縮小画像は一時ファイルとして作り、読んだらすぐ消す。
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import decodeJpeg from 'jpeg-js/lib/decoder';

import { base64ToBytes } from '../../domain/base64';
import { ANALYSIS_SIZE, rgbaToGray, type GrayImage } from '../../domain/quality';

export async function loadGrayImage(uri: string, size: { width: number | null; height: number | null }): Promise<GrayImage> {
  const landscape = (size.width ?? 1) >= (size.height ?? 0);
  const context = ImageManipulator.manipulate(uri).resize(landscape ? { width: ANALYSIS_SIZE } : { height: ANALYSIS_SIZE });
  const ref = await context.renderAsync();
  try {
    const out = await ref.saveAsync({ base64: true, format: SaveFormat.JPEG, compress: 0.92 });
    try {
      if (!out.base64) throw new Error('縮小画像を読めませんでした');
      const raw = decodeJpeg(base64ToBytes(out.base64), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 64 });
      return rgbaToGray(raw.data, raw.width, raw.height);
    } finally {
      try {
        new File(out.uri).delete();
      } catch {
        // 一時ファイルが消せなくても解析結果には影響しない（OS がいずれ片付ける）
      }
    }
  } finally {
    ref.release();
    context.release();
  }
}
