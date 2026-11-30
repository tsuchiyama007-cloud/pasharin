/**
 * ブラウザ版の「写真ライブラリ」。
 *
 * ブラウザからはスマホの写真ライブラリを直接読めない。そこで、
 * - ユーザーが「写真を選ぶ」で選んだファイル（その場で読むだけ。コピー・アップロードはしない）
 * - 動作確認用の「お試し写真」（public/demo/ に入っている架空の写真）
 * を写真ライブラリとして扱う。
 *
 * 選んだファイルは、ページを閉じると見られなくなる（ブラウザの仕様）。お気に入り・解析結果は
 * ファイルの指紋（名前・大きさ・更新日時）で覚えているので、同じファイルを選び直すと元に戻る。
 */
import type { LibraryPhoto, PhotoPermissionState } from '../../domain/types';
import { readExifDate } from '../../domain/exifDate';
import { DEMO_PHOTOS } from './demoPhotos';
import type { PhotoPage, PhotoRepository } from './PhotoRepository';

interface Entry {
  photo: LibraryPhoto;
  url: string;
}

export interface WebPhotoRepository extends PhotoRepository {
  readonly platform: 'web';
  /** ファイル選択を開く。選んだ枚数を返す（キャンセルは 0） */
  pickFiles(): Promise<number>;
  addFiles(files: File[]): Promise<number>;
  setDemoEnabled(enabled: boolean): void;
  isDemoEnabled(): boolean;
}

export function fileFingerprint(f: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `file:${f.name}:${f.size}:${f.lastModified}`;
}

/** 画像の大きさを読む（読めなければ null） */
function imageSize(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function createWebPhotoRepository(options: { demo: boolean; baseUrl?: string }): WebPhotoRepository {
  const files = new Map<string, Entry>();
  let demo = options.demo;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const base = options.baseUrl ?? (typeof window !== 'undefined' ? new URL('.', window.location.href).toString() : '/');

  const demoEntries = (): Entry[] =>
    demo
      ? DEMO_PHOTOS.map((d) => ({
          url: new URL(`demo/${d.file}`, base).toString(),
          photo: {
            assetId: `demo:${d.file}`,
            mediaType: 'image',
            createdAt: d.createdAt,
            modifiedAt: d.createdAt,
            width: d.width,
            height: d.height,
            durationMs: null,
            isOsFavorite: false,
            filename: d.file,
          },
        }))
      : [];

  const all = (): Entry[] =>
    [...demoEntries(), ...files.values()].sort((a, b) => (b.photo.createdAt ?? 0) - (a.photo.createdAt ?? 0));

  const repo: WebPhotoRepository = {
    platform: 'web',

    async getPermissionState(): Promise<PhotoPermissionState> {
      return all().length > 0 ? 'limited' : 'undetermined';
    },

    async requestPermission() {
      await repo.pickFiles();
      return repo.getPermissionState();
    },

    canChangeSelection: () => true,

    async changeSelection() {
      await repo.pickFiles();
    },

    pickFiles() {
      // ボタンを押したその場で input を開く必要がある（ブラウザの制限）ので、await より前に click する
      return new Promise<number>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp,image/heic,image/heif';
        input.multiple = true;
        input.style.display = 'none';
        let done = false;
        const finish = async (list: File[]) => {
          if (done) return;
          done = true;
          input.remove();
          resolve(list.length ? await repo.addFiles(list) : 0);
        };
        input.addEventListener('change', () => void finish(Array.from(input.files ?? [])));
        input.addEventListener('cancel', () => void finish([]));
        document.body.appendChild(input);
        input.click();
      });
    },

    async addFiles(list) {
      let added = 0;
      for (const file of list) {
        if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) continue;
        const id = fileFingerprint(file);
        if (files.has(id)) continue;
        const url = URL.createObjectURL(file);
        const [size, exifDate] = await Promise.all([
          imageSize(url),
          file.slice(0, 256 * 1024).arrayBuffer().then(readExifDate, () => null),
        ]);
        files.set(id, {
          url,
          photo: {
            assetId: id,
            mediaType: 'image',
            createdAt: exifDate ?? file.lastModified ?? null,
            modifiedAt: file.lastModified ?? null,
            width: size?.width ?? null,
            height: size?.height ?? null,
            durationMs: null,
            isOsFavorite: false,
            filename: file.name,
          },
        });
        added++;
      }
      if (added) notify();
      return added;
    },

    setDemoEnabled(enabled) {
      if (demo === enabled) return;
      demo = enabled;
      notify();
    },

    isDemoEnabled: () => demo,

    async getPhotos(cursor, limit): Promise<PhotoPage> {
      const offset = cursor ? Number(cursor) : 0;
      const list = all();
      const items = list.slice(offset, offset + limit).map((e) => e.photo);
      return { items, nextCursor: offset + limit < list.length ? String(offset + limit) : null };
    },

    async getDisplayUri(assetId) {
      if (assetId.startsWith('demo:')) return demo ? new URL(`demo/${assetId.slice(5)}`, base).toString() : null;
      return files.get(assetId)?.url ?? null;
    },

    watchLibraryChanges(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return repo;
}
