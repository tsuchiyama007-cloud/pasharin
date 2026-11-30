/**
 * ブラウザ版：メモリ上の DB を使い、内容をブラウザの保存領域（localStorage）に保存する。
 * 保存するのは参照情報・お気に入り・解析結果・設定だけ（画像は保存しない）。
 * 保存に失敗しても（容量不足・プライベートブラウズなど）、アプリはそのまま使える。
 */
import type { AppDatabase } from './AppDatabase';
import { MemoryDatabase, type MemorySnapshot } from './MemoryDatabase';

export const STORAGE_KEY = 'pasharin:db:v1';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export async function openAppDatabase(): Promise<AppDatabase> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    timer = null;
    try {
      storage()?.setItem(STORAGE_KEY, JSON.stringify(db.snapshot()));
    } catch {
      // 保存できなくても動作は続ける
    }
  };
  const db = new MemoryDatabase(() => {
    if (!timer) timer = setTimeout(save, 300);
  });
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (raw) db.restore(JSON.parse(raw) as MemorySnapshot);
  } catch {
    // 壊れていたら空から始める
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => timer && (clearTimeout(timer), save()));
  }
  return db;
}
