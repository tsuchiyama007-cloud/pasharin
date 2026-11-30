import type { LibraryPhoto } from '../../src/domain/types';

let n = 0;
/** テスト用の写真メタデータ */
export function libPhoto(over: Partial<LibraryPhoto> = {}): LibraryPhoto {
  n++;
  return {
    assetId: `asset-${n}`,
    mediaType: 'image',
    createdAt: Date.UTC(2026, 10, 1) + n * 60_000,
    modifiedAt: 1000 + n,
    width: 4032,
    height: 3024,
    durationMs: null,
    isOsFavorite: false,
    filename: `IMG_${n}.jpg`,
    ...over,
  };
}
