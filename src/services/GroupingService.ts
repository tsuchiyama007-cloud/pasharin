/**
 * 似ている写真のグループ分けを、品質チェックの結果から作り直す。
 * 解析済みの写真の集合が前回と同じなら、何もしない（毎回の作り直しで時間を使わないように）。
 */
import type { AppDatabase } from '../data/db/AppDatabase';
import { QUALITY_MODEL_VERSION } from '../domain/quality';
import { groupSimilarPhotos, groupingSignature } from '../domain/similarity';

const SIGNATURE_KEY = 'groups.signature';

export class GroupingService {
  private running: Promise<boolean> | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly now: () => number = Date.now,
  ) {}

  /** 必要ならグループを作り直す。作り直したら true */
  rebuildIfNeeded(): Promise<boolean> {
    if (!this.running) {
      this.running = this.rebuild().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async rebuild(): Promise<boolean> {
    const analyzed = await this.db.getAnalyzedPhotos(QUALITY_MODEL_VERSION);
    const signature = groupingSignature(analyzed);
    if ((await this.db.getSetting(SIGNATURE_KEY)) === signature) return false;
    await this.db.replaceSimilarGroups(groupSimilarPhotos(analyzed), this.now());
    await this.db.setSetting(SIGNATURE_KEY, signature);
    return true;
  }
}
