/** スマホアプリ版の写真ライブラリを作る */
import { createNativePhotoRepository } from './nativePhotoRepository';
import type { PhotoRepository } from './PhotoRepository';

export function createPhotoRepository(_options: { demo: boolean }): PhotoRepository {
  return createNativePhotoRepository();
}
