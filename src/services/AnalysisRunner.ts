/**
 * 端末内の品質チェックを、少しずつ順番に進める（TECHNICAL_DESIGN 7.2・7.3）。
 *
 * - 一度に少しずつ（batchSize 枚）解析し、1枚ごとに画面の処理へ順番を譲る（画面の操作を優先）
 * - スクロール中など、ユーザーが操作している間は次の写真に進まずに待つ（waitForIdle）
 * - 結果は1枚ずつ DB に保存するので、途中でアプリを閉じても、次は続きから再開できる
 * - 同じ写真・同じ版の結果は使い回す。写真が編集されたり、解析の版を上げたりしたものだけやり直す
 * - バッテリー残量が少ないときなどは一時停止する（shouldPause）
 * - 失敗した写真は「失敗」として保存し、再試行ボタンで解析し直せる
 */
import type { AppDatabase } from '../data/db/AppDatabase';
import { QUALITY_MODEL_NAME, QUALITY_MODEL_VERSION, analyzeQuality, type GrayImage } from '../domain/quality';
import type { PhotoRecord } from '../domain/types';

export type RunnerStatus = 'idle' | 'running' | 'paused' | 'done';

export interface RunnerState {
  status: RunnerStatus;
  /** 今回の実行で解析した枚数 */
  processed: number;
  /** 一時停止の理由（画面に出す文） */
  pauseReason: string | null;
}

export interface AnalysisRunnerDeps {
  db: AppDatabase;
  getUri: (assetId: string) => Promise<string | null>;
  loadGray: (uri: string, size: { width: number | null; height: number | null }) => Promise<GrayImage>;
  /** 一時停止すべきなら理由を返す（例：バッテリー残量が少ない） */
  shouldPause?: () => Promise<string | null>;
  /** 1枚ごとに画面の処理へ順番を譲る */
  yieldToUi?: () => Promise<void>;
  /** ユーザーの操作が落ち着くまで待つ（スクロール中に解析で画面が重くならないように） */
  waitForIdle?: () => Promise<void>;
  now?: () => number;
  batchSize?: number;
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class AnalysisRunner {
  private state: RunnerState = { status: 'idle', processed: 0, pauseReason: null };
  private listeners = new Set<(s: RunnerState) => void>();
  private loop: Promise<void> | null = null;
  private stopRequested: string | null = null;
  private readonly deps: Required<AnalysisRunnerDeps>;

  constructor(deps: AnalysisRunnerDeps) {
    this.deps = {
      shouldPause: async () => null,
      yieldToUi: defaultYield,
      waitForIdle: async () => {},
      now: Date.now,
      batchSize: 4,
      ...deps,
    };
  }

  getState(): RunnerState {
    return this.state;
  }

  subscribe(listener: (s: RunnerState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<RunnerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  /** 解析を始める（すでに動いていれば何もしない）。終わるまで待てる Promise を返す */
  start(): Promise<void> {
    if (this.loop) return this.loop;
    this.stopRequested = null;
    this.set({ status: 'running', processed: 0, pauseReason: null });
    this.loop = this.run().finally(() => {
      this.loop = null;
    });
    return this.loop;
  }

  /** 一時停止する（今の1枚が終わったところで止まる） */
  pause(reason = '一時停止しました'): Promise<void> {
    if (!this.loop) {
      if (this.state.status === 'running') this.set({ status: 'paused', pauseReason: reason });
      return Promise.resolve();
    }
    this.stopRequested = reason;
    return this.loop;
  }

  private async run(): Promise<void> {
    const { db, batchSize } = this.deps;
    try {
      for (;;) {
        if (this.stopRequested) return this.set({ status: 'paused', pauseReason: this.stopRequested });
        const reason = await this.deps.shouldPause();
        if (reason) return this.set({ status: 'paused', pauseReason: reason });

        const batch = await db.getPhotosNeedingAnalysis(QUALITY_MODEL_VERSION, batchSize);
        if (batch.length === 0) return this.set({ status: 'done', pauseReason: null });

        for (const photo of batch) {
          await this.deps.waitForIdle();
          if (this.stopRequested) break;
          await this.analyzeOne(photo);
          this.set({ processed: this.state.processed + 1 });
          await this.deps.yieldToUi();
        }
      }
    } catch (e) {
      // DB が使えないなど、続けられないとき
      this.set({ status: 'paused', pauseReason: `解析を続けられませんでした（${e instanceof Error ? e.message : String(e)}）` });
    }
  }

  private async analyzeOne(photo: PhotoRecord): Promise<void> {
    const { db, now } = this.deps;
    const base = {
      photoId: photo.id,
      analysisType: 'quality' as const,
      modelName: QUALITY_MODEL_NAME,
      modelVersion: QUALITY_MODEL_VERSION,
      photoModifiedAt: photo.modifiedAt,
    };
    try {
      const uri = await this.deps.getUri(photo.assetId);
      if (!uri) throw new Error('写真を参照できません');
      const gray = await this.deps.loadGray(uri, { width: photo.width, height: photo.height });
      const result = analyzeQuality(gray);
      await db.saveAnalysis({ ...base, status: 'completed', result, error: null, updatedAt: now() });
    } catch (e) {
      await db.saveAnalysis({
        ...base,
        status: 'failed',
        result: null,
        error: e instanceof Error ? e.message : String(e),
        updatedAt: now(),
      });
    }
  }
}
