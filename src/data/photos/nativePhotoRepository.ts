/**
 * スマホアプリ版の写真ライブラリ（expo-media-library）。
 * Android：MediaStore（Android 13 以降は「写真」だけの権限、14 以降の部分アクセスに対応）
 * iOS：PhotoKit（限定アクセスに対応）
 *
 * MVP では画像だけを対象にする（動画は SPEC_NOTES.md の「仮決め」参照）。
 */
import { Platform as RNPlatform } from 'react-native';
import {
  Asset,
  AssetField,
  MediaType,
  Query,
  addListener,
  getPermissionsAsync,
  presentPermissionsPicker,
  requestPermissionsAsync,
} from 'expo-media-library';

import type { LibraryPhoto } from '../../domain/types';
import { toPermissionState } from './permission';
import type { PhotoPage, PhotoRepository } from './PhotoRepository';

/** Android 13 以降で求める権限は「写真」だけ（動画・音声は求めない：MASTER_PROMPT 4.3） */
const GRANULAR: ['photo'] = ['photo'];

export function createNativePhotoRepository(): PhotoRepository {
  const uriCache = new Map<string, string>();
  const platform = RNPlatform.OS === 'ios' ? 'ios' : 'android';

  return {
    platform,

    async getPermissionState() {
      return toPermissionState(await getPermissionsAsync(false, GRANULAR));
    },

    async requestPermission() {
      return toPermissionState(await requestPermissionsAsync(false, GRANULAR));
    },

    canChangeSelection(state) {
      if (state !== 'limited') return false;
      return platform === 'ios' || (RNPlatform.OS === 'android' && Number(RNPlatform.Version) >= 34);
    },

    async changeSelection() {
      await presentPermissionsPicker(['photo']);
    },

    async getPhotos(cursor, limit) {
      const offset = cursor ? Number(cursor) : 0;
      const assets = await new Query()
        .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
        .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
        .limit(limit)
        .offset(offset)
        .exeForMetadata();
      const items: LibraryPhoto[] = assets.map((a) => ({
        assetId: a.id,
        mediaType: a.mediaType === MediaType.VIDEO ? 'video' : 'image',
        createdAt: a.creationTime ?? null,
        modifiedAt: a.modificationTime ?? null,
        width: a.width ?? null,
        height: a.height ?? null,
        durationMs: a.duration != null ? Math.round(a.duration * 1000) : null,
        isOsFavorite: !!a.isFavorite,
        filename: a.filename ?? null,
      }));
      return { items, nextCursor: assets.length < limit ? null : String(offset + assets.length) } satisfies PhotoPage;
    },

    async getDisplayUri(assetId) {
      const cached = uriCache.get(assetId);
      if (cached) return cached;
      try {
        const uri = await new Asset(assetId).getUri();
        if (uriCache.size > 2000) uriCache.clear();
        uriCache.set(assetId, uri);
        return uri;
      } catch {
        return null; // 削除された・権限がなくなった
      }
    },

    watchLibraryChanges(listener) {
      const sub = addListener(() => listener());
      return () => sub.remove();
    },
  };
}
