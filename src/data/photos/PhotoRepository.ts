/**
 * 写真ライブラリの窓口。Android・iOS・ブラウザの違いをここで隠す（TECHNICAL_DESIGN 5.3）。
 *
 * - スマホアプリ版：nativePhotoRepository.ts（expo-media-library。Android は MediaStore、iOS は PhotoKit）
 * - ブラウザ版：webPhotoRepository.ts（ブラウザでは写真ライブラリを直接読めないため、ユーザーが選んだファイルだけを扱う）
 *
 * どちらも写真をアプリの領域へコピーしない。
 */
import type { LibraryPhoto, Platform, PhotoPermissionState } from '../../domain/types';

export interface PhotoPage {
  items: LibraryPhoto[];
  /** 次のページを読むための印。最後のページなら null */
  nextCursor: string | null;
}

export interface PhotoRepository {
  readonly platform: Platform;

  getPermissionState(): Promise<PhotoPermissionState>;
  /** OS の許可ダイアログを出す（ブラウザ版はファイル選択を開く） */
  requestPermission(): Promise<PhotoPermissionState>;

  /**
   * 「一部の写真だけ許可」の状態で、見せる写真を追加・変更する画面を開けるか。
   * iOS 限定アクセス・Android 14 以降の部分アクセス・ブラウザ版で true
   */
  canChangeSelection(state: PhotoPermissionState): boolean;
  changeSelection(): Promise<void>;

  /** 写真のメタデータを新しい順にページごとに読む（画像は読み込まない） */
  getPhotos(cursor: string | null, limit: number): Promise<PhotoPage>;

  /**
   * 画面に表示するための URI。すぐに返す（1枚ごとに OS へ問い合わせない：一覧を速く出すため）。
   * 削除などで実際には読めないこともあり、そのときは表示側で「参照不可」にする。
   * 作れないとき（ブラウザ版で、ページを開き直して見えなくなった写真など）は null
   */
  getDisplayUri(assetId: string): string | null;

  /** 写真ライブラリが変わったら呼ばれる。戻り値の関数で購読をやめる */
  watchLibraryChanges(listener: () => void): () => void;
}
