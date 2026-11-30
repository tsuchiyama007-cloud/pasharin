/**
 * メモリ上の DB（ブラウザ版で使う）。
 * 中身は snapshot() で JSON にでき、restore() で戻せる。ブラウザ版は、これをブラウザの保存領域
 * （localStorage）に保存する（src/data/db/openDatabase.web.ts）。
 * 保存するのは写真の参照情報・お気に入り・解析結果・設定だけで、画像そのものは保存しない。
 */
import type { AnalysisRecord, Availability, LibraryPhoto, Platform, PhotoFilter, PhotoRecord, QualityLabel } from '../../domain/types';
import { EMPTY_LABEL_COUNTS, type AnalysisStats, type AppDatabase, type ListOptions, type UpsertResult } from './AppDatabase';

interface StoredPhoto extends PhotoRecord {
  seenRun: number;
}

export interface MemorySnapshot {
  version: 1;
  nextId: number;
  photos: StoredPhoto[];
  analyses: AnalysisRecord[];
  settings: Record<string, string>;
}

const byNewest = (a: StoredPhoto, b: StoredPhoto) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.id - a.id;

export class MemoryDatabase implements AppDatabase {
  private nextId = 1;
  private photos = new Map<number, StoredPhoto>();
  private byAsset = new Map<string, number>();
  private analyses = new Map<number, AnalysisRecord>();
  private settings = new Map<string, string>();

  /** 内容が変わるたびに呼ばれる（ブラウザ版はここで保存する） */
  constructor(private readonly onChange: () => void = () => {}) {}

  snapshot(): MemorySnapshot {
    return {
      version: 1,
      nextId: this.nextId,
      photos: [...this.photos.values()],
      analyses: [...this.analyses.values()],
      settings: Object.fromEntries(this.settings),
    };
  }

  restore(s: MemorySnapshot): void {
    if (s?.version !== 1) return;
    this.nextId = s.nextId;
    this.photos = new Map(s.photos.map((p) => [p.id, p]));
    this.byAsset = new Map(s.photos.map((p) => [p.assetId, p.id]));
    this.analyses = new Map(s.analyses.filter((a) => this.photos.has(a.photoId)).map((a) => [a.photoId, a]));
    this.settings = new Map(Object.entries(s.settings));
  }

  private static copy({ seenRun: _seenRun, ...p }: StoredPhoto): PhotoRecord {
    return { ...p };
  }

  private matches(p: StoredPhoto, filter: PhotoFilter): boolean {
    if (p.availability !== 'available') return false;
    if (filter.kind === 'favorites') return p.isFavorite;
    if (filter.kind === 'quality') {
      const a = this.analyses.get(p.id);
      return a?.status === 'completed' && !!a.result?.labels.includes(filter.label);
    }
    return true;
  }

  private isCurrent(p: StoredPhoto, a: AnalysisRecord | undefined, modelVersion: string): a is AnalysisRecord {
    return !!a && a.modelVersion === modelVersion && (a.photoModifiedAt ?? -1) === (p.modifiedAt ?? -1);
  }

  async upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult> {
    let inserted = 0;
    let updated = 0;
    for (const ph of photos) {
      const id = this.byAsset.get(ph.assetId);
      const existing = id != null ? this.photos.get(id) : undefined;
      if (existing) {
        this.photos.set(existing.id, { ...existing, ...ph, platform, availability: 'available', seenRun: syncRun, lastSyncedAt: now });
        updated++;
      } else {
        const newId = this.nextId++;
        this.photos.set(newId, { ...ph, id: newId, platform, isFavorite: false, availability: 'available', seenRun: syncRun, lastSyncedAt: now });
        this.byAsset.set(ph.assetId, newId);
        inserted++;
      }
    }
    if (photos.length) this.onChange();
    return { inserted, updated };
  }

  async markUnseen(syncRun: number, availability: Exclude<Availability, 'available'>): Promise<number> {
    let n = 0;
    for (const p of this.photos.values()) {
      if (p.seenRun !== syncRun && p.availability !== availability) {
        p.availability = availability;
        n++;
      }
    }
    if (n) this.onChange();
    return n;
  }

  async listPhotos({ filter, limit, offset }: ListOptions): Promise<PhotoRecord[]> {
    return [...this.photos.values()]
      .filter((p) => this.matches(p, filter))
      .sort(byNewest)
      .slice(offset, offset + limit)
      .map(MemoryDatabase.copy);
  }

  async countPhotos(filter: PhotoFilter): Promise<number> {
    let n = 0;
    for (const p of this.photos.values()) if (this.matches(p, filter)) n++;
    return n;
  }

  async getPhoto(id: number): Promise<PhotoRecord | null> {
    const p = this.photos.get(id);
    return p ? MemoryDatabase.copy(p) : null;
  }

  async getPhotoByAssetId(assetId: string): Promise<PhotoRecord | null> {
    const id = this.byAsset.get(assetId);
    return id != null ? this.getPhoto(id) : null;
  }

  async setFavorite(id: number, isFavorite: boolean): Promise<void> {
    const p = this.photos.get(id);
    if (!p) return;
    p.isFavorite = isFavorite;
    this.onChange();
  }

  async getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]> {
    return [...this.photos.values()]
      .filter((p) => p.availability === 'available' && p.mediaType === 'image')
      .filter((p) => {
        const a = this.analyses.get(p.id);
        return !this.isCurrent(p, a, modelVersion) || a.status === 'queued' || a.status === 'running';
      })
      .sort(byNewest)
      .slice(0, limit)
      .map(MemoryDatabase.copy);
  }

  async saveAnalysis(record: AnalysisRecord): Promise<void> {
    if (!this.photos.has(record.photoId)) return;
    this.analyses.set(record.photoId, { ...record });
    this.onChange();
  }

  async getAnalysis(photoId: number): Promise<AnalysisRecord | null> {
    const a = this.analyses.get(photoId);
    return a ? { ...a } : null;
  }

  async getAnalysisStats(modelVersion: string): Promise<AnalysisStats> {
    const stats: AnalysisStats = { total: 0, completed: 0, failed: 0, byLabel: EMPTY_LABEL_COUNTS() };
    for (const p of this.photos.values()) {
      if (p.availability !== 'available' || p.mediaType !== 'image') continue;
      stats.total++;
      const a = this.analyses.get(p.id);
      if (!this.isCurrent(p, a, modelVersion)) continue;
      if (a.status === 'completed') {
        stats.completed++;
        for (const label of a.result?.labels ?? []) stats.byLabel[label as QualityLabel]++;
      } else if (a.status === 'failed') {
        stats.failed++;
      }
    }
    return stats;
  }

  async clearFailedAnalyses(): Promise<number> {
    let n = 0;
    for (const [id, a] of this.analyses) {
      if (a.status === 'failed') {
        this.analyses.delete(id);
        n++;
      }
    }
    if (n) this.onChange();
    return n;
  }

  async getSetting(key: string): Promise<string | null> {
    return this.settings.get(key) ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.settings.set(key, value);
    this.onChange();
  }

  async resetAll(): Promise<void> {
    this.nextId = 1;
    this.photos.clear();
    this.byAsset.clear();
    this.analyses.clear();
    this.settings.clear();
    this.onChange();
  }
}
