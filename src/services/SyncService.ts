/**
 * 写真ライブラリとローカル DB を合わせる（TECHNICAL_DESIGN 5 / 6、MASTER_PROMPT 5.1・8）。
 *
 * 1. 写真のメタデータだけをページごとに読む（画像は読まない）
 * 2. DB に登録・更新し、今回見つかった印（同期番号）を付ける
 * 3. 見つからなかった写真は「参照不可」にする（削除された／一部許可の範囲外になった）
 *    解析結果やお気に入りは消さずに残すので、写真が戻ってくれば元どおりになる
 *
 * 同期中にもう一度呼ばれたら、終わってからもう1回だけやり直す。
 */
import type { AppDatabase } from '../data/db/AppDatabase';
import type { PhotoRepository } from '../data/photos/PhotoRepository';
import type { PhotoPermissionState } from '../domain/types';

export const SYNC_PAGE_SIZE = 200;

export interface SyncSummary {
  status: 'synced' | 'no_permission';
  permission: PhotoPermissionState;
  seen: number;
  inserted: number;
  /** 内容が変わった写真の枚数 */
  updated: number;
  unavailable: number;
}

/** 同期で何か変わったか（変わっていなければ、画面を読み直さなくてよい） */
export const syncChanged = (s: SyncSummary) => s.inserted + s.updated + s.unavailable > 0;

export class SyncService {
  private running: Promise<SyncSummary> | null = null;
  private again = false;

  constructor(
    private readonly repo: PhotoRepository,
    private readonly db: AppDatabase,
    private readonly now: () => number = Date.now,
  ) {}

  sync(): Promise<SyncSummary> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        let summary: SyncSummary;
        do {
          this.again = false;
          summary = await this.syncOnce();
        } while (this.again);
        return summary;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async syncOnce(): Promise<SyncSummary> {
    const permission = await this.repo.getPermissionState();
    if (permission !== 'granted' && permission !== 'limited') {
      return { status: 'no_permission', permission, seen: 0, inserted: 0, updated: 0, unavailable: 0 };
    }
    const run = Number((await this.db.getSetting('sync.run')) ?? '0') + 1;
    await this.db.setSetting('sync.run', String(run));

    let cursor: string | null = null;
    let seen = 0;
    let inserted = 0;
    let updated = 0;
    do {
      const page = await this.repo.getPhotos(cursor, SYNC_PAGE_SIZE);
      const r = await this.db.upsertLibraryPhotos(this.repo.platform, page.items, run, this.now());
      seen += page.items.length;
      inserted += r.inserted;
      updated += r.updated;
      cursor = page.nextCursor;
    } while (cursor);

    const unavailable = await this.db.markUnseen(run, permission === 'limited' ? 'permission_limited' : 'missing');
    await this.db.setSetting('sync.lastAt', String(this.now()));
    return { status: 'synced', permission, seen, inserted, updated, unavailable };
  }
}
