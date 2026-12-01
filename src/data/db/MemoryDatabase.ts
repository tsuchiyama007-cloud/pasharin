/**
 * メモリ上の DB（ブラウザ版で使う）。
 * 中身は snapshot() で JSON にでき、restore() で戻せる。ブラウザ版は、これをブラウザの保存領域
 * （localStorage）に保存する（src/data/db/openDatabase.web.ts）。
 * 保存するのは写真の参照情報・お気に入り・解析結果・アルバム・子ども・設定だけで、画像そのものは保存しない。
 */
import type { AnalyzedPhoto, SimilarGroup } from '../../domain/similarity';
import type {
  Album,
  AlbumSummary,
  AnalysisRecord,
  Availability,
  Child,
  ChildSummary,
  GroupMember,
  GroupSummary,
  LibraryPhoto,
  Platform,
  PhotoFilter,
  PhotoGroupInfo,
  PhotoRecord,
  QualityLabel,
} from '../../domain/types';
import { EMPTY_LABEL_COUNTS, normalizeFilter, type AnalysisStats, type AppDatabase, type ListOptions, type UpsertResult } from './AppDatabase';

interface StoredPhoto extends PhotoRecord {
  seenRun: number;
}
interface StoredGroup {
  id: number;
  type: 'similar' | 'burst';
  items: { photoId: number; score: number; isBest: boolean }[];
}
interface Link {
  a: number;
  b: number;
  at: number;
}

export interface MemorySnapshot {
  version: 1 | 2;
  nextId: number;
  photos: StoredPhoto[];
  analyses: AnalysisRecord[];
  settings: Record<string, string>;
  // 版2から
  nextOtherId?: number;
  groups?: StoredGroup[];
  albums?: Album[];
  albumPhotos?: Link[];
  children?: Child[];
  photoChildren?: Link[];
}

const byNewest = (a: PhotoRecord, b: PhotoRecord) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || b.id - a.id;

export class MemoryDatabase implements AppDatabase {
  private nextId = 1;
  private nextOtherId = 1;
  private photos = new Map<number, StoredPhoto>();
  private byAsset = new Map<string, number>();
  private analyses = new Map<number, AnalysisRecord>();
  private settings = new Map<string, string>();
  private groups = new Map<number, StoredGroup>();
  private albums = new Map<number, Album>();
  /** アルバムID → (写真ID → 追加日時) */
  private albumPhotos = new Map<number, Map<number, number>>();
  private children = new Map<number, Child>();
  /** 子どもID → (写真ID → 追加日時) */
  private photoChildren = new Map<number, Map<number, number>>();

  /** 内容が変わるたびに呼ばれる（ブラウザ版はここで保存する） */
  constructor(private readonly onChange: () => void = () => {}) {}

  snapshot(): MemorySnapshot {
    const links = (m: Map<number, Map<number, number>>): Link[] => [...m].flatMap(([a, inner]) => [...inner].map(([b, at]) => ({ a, b, at })));
    return {
      version: 2,
      nextId: this.nextId,
      nextOtherId: this.nextOtherId,
      photos: [...this.photos.values()],
      analyses: [...this.analyses.values()],
      settings: Object.fromEntries(this.settings),
      groups: [...this.groups.values()],
      albums: [...this.albums.values()],
      albumPhotos: links(this.albumPhotos),
      children: [...this.children.values()],
      photoChildren: links(this.photoChildren),
    };
  }

  restore(s: MemorySnapshot): void {
    if (s?.version !== 1 && s?.version !== 2) return;
    this.nextId = s.nextId;
    this.nextOtherId = s.nextOtherId ?? 1;
    this.photos = new Map(s.photos.map((p) => [p.id, p]));
    this.byAsset = new Map(s.photos.map((p) => [p.assetId, p.id]));
    this.analyses = new Map(s.analyses.filter((a) => this.photos.has(a.photoId)).map((a) => [a.photoId, a]));
    this.settings = new Map(Object.entries(s.settings));
    this.groups = new Map((s.groups ?? []).map((g) => [g.id, g]));
    this.albums = new Map((s.albums ?? []).map((a) => [a.id, a]));
    this.children = new Map((s.children ?? []).map((c) => [c.id, c]));
    const toLinks = (list: Link[] | undefined) => {
      const m = new Map<number, Map<number, number>>();
      for (const { a, b, at } of list ?? []) {
        if (!m.has(a)) m.set(a, new Map());
        m.get(a)!.set(b, at);
      }
      return m;
    };
    this.albumPhotos = toLinks(s.albumPhotos);
    this.photoChildren = toLinks(s.photoChildren);
  }

  private static copy({ seenRun: _seenRun, ...p }: StoredPhoto): PhotoRecord {
    return { ...p };
  }

  private available(): StoredPhoto[] {
    return [...this.photos.values()].filter((p) => p.availability === 'available');
  }

  private matches(p: StoredPhoto, filter: PhotoFilter): boolean {
    if (p.availability !== 'available') return false;
    const f = normalizeFilter(filter);
    if (f.favoritesOnly && !p.isFavorite) return false;
    if (f.label) {
      const a = this.analyses.get(p.id);
      if (a?.status !== 'completed' || !a.result?.labels.includes(f.label)) return false;
    }
    if (f.albumId != null && !this.albumPhotos.get(f.albumId)?.has(p.id)) return false;
    if (f.childId != null && !this.photoChildren.get(f.childId)?.has(p.id)) return false;
    if (f.groupId != null && !this.groups.get(f.groupId)?.items.some((i) => i.photoId === p.id)) return false;
    if (f.from != null && (p.createdAt == null || p.createdAt < f.from)) return false;
    if (f.to != null && (p.createdAt == null || p.createdAt >= f.to)) return false;
    if (f.text) {
      const t = f.text.toLowerCase();
      const has = (s: string | null | undefined) => !!s && s.toLowerCase().includes(t);
      const inAlbum = [...this.albumPhotos].some(([albumId, m]) => m.has(p.id) && has(this.albums.get(albumId)?.title));
      const inChild = [...this.photoChildren].some(([childId, m]) => m.has(p.id) && has(this.children.get(childId)?.displayName));
      if (!has(p.filename) && !inAlbum && !inChild) return false;
    }
    return true;
  }

  private isCurrent(p: StoredPhoto, a: AnalysisRecord | undefined, modelVersion: string): a is AnalysisRecord {
    return !!a && a.modelVersion === modelVersion && (a.photoModifiedAt ?? -1) === (p.modifiedAt ?? -1);
  }

  // ── 写真 ──

  async upsertLibraryPhotos(platform: Platform, photos: LibraryPhoto[], syncRun: number, now: number): Promise<UpsertResult> {
    let inserted = 0;
    let updated = 0;
    let touched = false;
    for (const ph of photos) {
      const id = this.byAsset.get(ph.assetId);
      const existing = id != null ? this.photos.get(id) : undefined;
      if (existing) {
        const same =
          existing.availability === 'available' &&
          existing.platform === platform &&
          (Object.keys(ph) as (keyof LibraryPhoto)[]).every((k) => existing[k] === ph[k]);
        if (!same) updated++;
        this.photos.set(existing.id, { ...existing, ...ph, platform, availability: 'available', seenRun: syncRun, lastSyncedAt: now });
      } else {
        const newId = this.nextId++;
        this.photos.set(newId, { ...ph, id: newId, platform, isFavorite: false, availability: 'available', seenRun: syncRun, lastSyncedAt: now });
        this.byAsset.set(ph.assetId, newId);
        inserted++;
      }
      touched = true;
    }
    if (touched) this.onChange();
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

  async listYears(): Promise<number[]> {
    const years = new Set<number>();
    for (const p of this.available()) if (p.createdAt != null) years.add(new Date(p.createdAt).getFullYear());
    return [...years].sort((a, b) => b - a);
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

  async setFavorites(ids: number[], isFavorite: boolean): Promise<void> {
    let n = 0;
    for (const id of ids) {
      const p = this.photos.get(id);
      if (p) {
        p.isFavorite = isFavorite;
        n++;
      }
    }
    if (n) this.onChange();
  }

  // ── 品質チェック ──

  async getPhotosNeedingAnalysis(modelVersion: string, limit: number): Promise<PhotoRecord[]> {
    return this.available()
      .filter((p) => p.mediaType === 'image')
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
    for (const p of this.available()) {
      if (p.mediaType !== 'image') continue;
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

  // ── 似ている写真 ──

  async getAnalyzedPhotos(modelVersion: string): Promise<AnalyzedPhoto[]> {
    const out: AnalyzedPhoto[] = [];
    for (const p of this.available()) {
      if (p.mediaType !== 'image') continue;
      const a = this.analyses.get(p.id);
      if (!this.isCurrent(p, a, modelVersion) || a.status !== 'completed' || !a.result) continue;
      out.push({ photoId: p.id, createdAt: p.createdAt, dHash: a.result.dHash, score: a.result.score });
    }
    return out.sort((x, y) => x.photoId - y.photoId);
  }

  async replaceSimilarGroups(groups: SimilarGroup[], _now: number): Promise<void> {
    this.groups.clear();
    for (const g of groups) {
      const id = this.nextOtherId++;
      this.groups.set(id, { id, type: g.type, items: g.items.map((i) => ({ ...i })) });
    }
    this.onChange();
  }

  private liveGroups(): { g: StoredGroup; members: GroupMember[]; newest: number }[] {
    const out: { g: StoredGroup; members: GroupMember[]; newest: number }[] = [];
    for (const g of this.groups.values()) {
      const members = this.membersOf(g);
      if (members.length < 2) continue;
      out.push({ g, members, newest: Math.max(...members.map((m) => m.photo.createdAt ?? 0)) });
    }
    return out.sort((a, b) => b.newest - a.newest || b.g.id - a.g.id);
  }

  private membersOf(g: StoredGroup): GroupMember[] {
    return g.items
      .map((i) => ({ i, p: this.photos.get(i.photoId) }))
      .filter((x): x is { i: StoredGroup['items'][number]; p: StoredPhoto } => x.p?.availability === 'available')
      .sort((a, b) => Number(b.i.isBest) - Number(a.i.isBest) || (a.p.createdAt ?? 0) - (b.p.createdAt ?? 0) || a.p.id - b.p.id)
      .map(({ i, p }) => ({ photo: MemoryDatabase.copy(p), score: i.score, isBest: i.isBest }));
  }

  async listGroups(limit: number, offset: number): Promise<GroupSummary[]> {
    return this.liveGroups()
      .slice(offset, offset + limit)
      .map(({ g, members }) => ({
        id: g.id,
        type: g.type,
        count: members.length,
        best: members.find((m) => m.isBest)?.photo ?? null,
        preview: members.slice(0, 5).map((m) => m.photo),
      }));
  }

  async countGroups(): Promise<number> {
    return this.liveGroups().length;
  }

  async getGroupMembers(groupId: number): Promise<GroupMember[]> {
    const g = this.groups.get(groupId);
    return g ? this.membersOf(g) : [];
  }

  async getGroupForPhoto(photoId: number): Promise<PhotoGroupInfo | null> {
    for (const g of this.groups.values()) {
      const item = g.items.find((i) => i.photoId === photoId);
      if (!item) continue;
      const members = this.membersOf(g);
      if (members.length < 2) return null;
      return { groupId: g.id, type: g.type, count: members.length, isBest: item.isBest, bestPhotoId: members.find((m) => m.isBest)?.photo.id ?? null };
    }
    return null;
  }

  // ── アルバム・子ども（共通） ──

  private linkedSummary(links: Map<number, number> | undefined): { count: number; cover: PhotoRecord | null } {
    const photos = [...(links?.keys() ?? [])]
      .map((id) => this.photos.get(id))
      .filter((p): p is StoredPhoto => p?.availability === 'available')
      .sort(byNewest);
    return { count: photos.length, cover: photos[0] ? MemoryDatabase.copy(photos[0]) : null };
  }

  private setLink(m: Map<number, Map<number, number>>, a: number, b: number, on: boolean, now: number) {
    if (on) {
      if (!m.has(a)) m.set(a, new Map());
      if (!m.get(a)!.has(b)) m.get(a)!.set(b, now);
    } else {
      m.get(a)?.delete(b);
    }
  }

  private idsFor(m: Map<number, Map<number, number>>, photoId: number): number[] {
    return [...m]
      .filter(([, inner]) => inner.has(photoId))
      .map(([id]) => id)
      .sort((a, b) => a - b);
  }

  // ── アルバム ──

  async listAlbums(): Promise<AlbumSummary[]> {
    return [...this.albums.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt || b.id - a.id)
      .map((a) => ({ ...a, ...this.linkedSummary(this.albumPhotos.get(a.id)) }));
  }

  async createAlbum(title: string, now: number): Promise<number> {
    const id = this.nextOtherId++;
    this.albums.set(id, { id, title, createdAt: now, updatedAt: now });
    this.onChange();
    return id;
  }

  async renameAlbum(id: number, title: string, now: number): Promise<void> {
    const a = this.albums.get(id);
    if (!a) return;
    this.albums.set(id, { ...a, title, updatedAt: now });
    this.onChange();
  }

  async deleteAlbum(id: number): Promise<void> {
    this.albums.delete(id);
    this.albumPhotos.delete(id);
    this.onChange();
  }

  async getAlbumIdsForPhoto(photoId: number): Promise<number[]> {
    return this.idsFor(this.albumPhotos, photoId);
  }

  async setPhotoInAlbum(albumId: number, photoId: number, inAlbum: boolean, now: number): Promise<void> {
    const a = this.albums.get(albumId);
    if (!a || !this.photos.has(photoId)) return;
    this.setLink(this.albumPhotos, albumId, photoId, inAlbum, now);
    this.albums.set(albumId, { ...a, updatedAt: now });
    this.onChange();
  }

  async addPhotosToAlbum(albumId: number, photoIds: number[], now: number): Promise<number> {
    const a = this.albums.get(albumId);
    if (!a) return 0;
    if (!this.albumPhotos.has(albumId)) this.albumPhotos.set(albumId, new Map());
    const m = this.albumPhotos.get(albumId)!;
    let added = 0;
    for (const id of photoIds) {
      if (this.photos.has(id) && !m.has(id)) {
        m.set(id, now);
        added++;
      }
    }
    this.albums.set(albumId, { ...a, updatedAt: now });
    this.onChange();
    return added;
  }

  async removePhotosFromAlbum(albumId: number, photoIds: number[], now: number): Promise<number> {
    const a = this.albums.get(albumId);
    const m = this.albumPhotos.get(albumId);
    if (!a || !m) return 0;
    let removed = 0;
    for (const id of photoIds) if (m.delete(id)) removed++;
    this.albums.set(albumId, { ...a, updatedAt: now });
    this.onChange();
    return removed;
  }

  async getAlbumPhotoIds(albumId: number): Promise<number[]> {
    return [...(this.albumPhotos.get(albumId)?.keys() ?? [])].sort((x, y) => x - y);
  }

  // ── 子ども ──

  async listChildren(): Promise<ChildSummary[]> {
    return [...this.children.values()]
      .sort((a, b) => (a.birthday == null ? 1 : 0) - (b.birthday == null ? 1 : 0) || (a.birthday ?? '').localeCompare(b.birthday ?? '') || a.id - b.id)
      .map((c) => ({ ...c, ...this.linkedSummary(this.photoChildren.get(c.id)) }));
  }

  async saveChild(child: Omit<Child, 'id'> & { id?: number }, _now: number): Promise<number> {
    const id = child.id ?? this.nextOtherId++;
    this.children.set(id, { id, displayName: child.displayName, birthday: child.birthday });
    this.onChange();
    return id;
  }

  async deleteChild(id: number): Promise<void> {
    this.children.delete(id);
    this.photoChildren.delete(id);
    this.onChange();
  }

  async getChildIdsForPhoto(photoId: number): Promise<number[]> {
    return this.idsFor(this.photoChildren, photoId);
  }

  async setPhotoChild(childId: number, photoId: number, on: boolean, now: number): Promise<void> {
    if (!this.children.has(childId) || !this.photos.has(photoId)) return;
    this.setLink(this.photoChildren, childId, photoId, on, now);
    this.onChange();
  }

  // ── 設定 ──

  async getSetting(key: string): Promise<string | null> {
    return this.settings.get(key) ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    this.settings.set(key, value);
    this.onChange();
  }

  async resetAll(): Promise<void> {
    this.nextId = 1;
    this.nextOtherId = 1;
    for (const m of [this.photos, this.byAsset, this.analyses, this.settings, this.groups, this.albums, this.albumPhotos, this.children, this.photoChildren]) {
      m.clear();
    }
    this.onChange();
  }
}
