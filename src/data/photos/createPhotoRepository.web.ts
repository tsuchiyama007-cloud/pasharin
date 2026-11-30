/** ブラウザ版の写真ライブラリを作る（選んだファイル＋お試し写真） */
import type { PhotoRepository } from './PhotoRepository';
import { createWebPhotoRepository } from './webPhotoRepository';

export function createPhotoRepository(options: { demo: boolean }): PhotoRepository {
  return createWebPhotoRepository({ demo: options.demo });
}
