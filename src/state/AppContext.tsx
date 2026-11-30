/**
 * アプリ全体の状態と操作をまとめる（Flutter 版設計の Riverpod に当たる部分。SPEC_NOTES.md 参照）。
 *
 * 起動の流れ：DB を開く → 初回案内が済んだか → 写真へのアクセス許可 → 同期 → 品質チェック（自動）
 * 画面はここから状態と操作を受け取り、DB や OS の API を直接呼ばない（TECHNICAL_DESIGN 3）。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import type { AppDatabase } from '../data/db/AppDatabase';
import { openAppDatabase } from '../data/db/openDatabase';
import { createPhotoRepository } from '../data/photos/createPhotoRepository';
import type { PhotoRepository } from '../data/photos/PhotoRepository';
import type { WebPhotoRepository } from '../data/photos/webPhotoRepository';
import { loadGrayImage } from '../data/pixels/loadGrayImage';
import type { PhotoPermissionState } from '../domain/types';
import { AnalysisRunner } from '../services/AnalysisRunner';
import { checkPower } from '../services/powerCheck';
import { SyncService, type SyncSummary } from '../services/SyncService';

export type Phase = 'loading' | 'onboarding' | 'permission' | 'main' | 'error';

export const SETTINGS = {
  onboardingDone: 'onboarding.done',
  autoAnalysis: 'analysis.auto',
  webDemo: 'web.demo',
} as const;

interface Services {
  db: AppDatabase;
  repo: PhotoRepository;
  sync: SyncService;
  runner: AnalysisRunner;
}

export interface AppContextValue {
  phase: Phase;
  error: string | null;
  permission: PhotoPermissionState;
  /** データが変わるたびに増える番号。画面はこれが変わったら読み直す */
  dataVersion: number;
  syncing: boolean;
  lastSync: SyncSummary | null;
  autoAnalysis: boolean;
  isWeb: boolean;
  demoEnabled: boolean;
  services: Services | null;

  completeOnboarding(): Promise<void>;
  requestPermission(): Promise<void>;
  /** 一部だけ許可のとき、見せる写真を追加・変更する（ブラウザ版は写真を選ぶ） */
  changeSelection(): Promise<void>;
  canChangeSelection: boolean;
  openOsSettings(): void;
  refresh(): Promise<void>;
  toggleFavorite(photoId: number, value: boolean): Promise<void>;
  setAutoAnalysis(value: boolean): Promise<void>;
  setDemoEnabled(value: boolean): Promise<void>;
  resetAppData(): Promise<void>;
  retry(): void;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider の中で使ってください');
  return v;
}

const hasAccess = (p: PhotoPermissionState) => p === 'granted' || p === 'limited';

export function AppProvider({ children }: { children: ReactNode }) {
  const [services, setServices] = useState<Services | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PhotoPermissionState>('undetermined');
  const [dataVersion, setDataVersion] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<SyncSummary | null>(null);
  const [autoAnalysis, setAutoAnalysisState] = useState(true);
  const [demoEnabled, setDemoEnabledState] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const autoRef = useRef(true);
  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  // 起動
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setPhase('loading');
        setError(null);
        const db = await openAppDatabase();
        const demo = (await db.getSetting(SETTINGS.webDemo)) === '1';
        const repo = createPhotoRepository({ demo });
        const sync = new SyncService(repo, db);
        const runner = new AnalysisRunner({
          db,
          getUri: (id) => repo.getDisplayUri(id),
          loadGray: loadGrayImage,
          shouldPause: checkPower,
        });
        const auto = (await db.getSetting(SETTINGS.autoAnalysis)) !== '0';
        const onboarded = (await db.getSetting(SETTINGS.onboardingDone)) === '1';
        const perm = await repo.getPermissionState();
        if (cancelled) return;
        autoRef.current = auto;
        setAutoAnalysisState(auto);
        setDemoEnabledState(demo);
        setServices({ db, repo, sync, runner });
        setPermission(perm);
        setPhase(!onboarded ? 'onboarding' : hasAccess(perm) ? 'main' : 'permission');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  /** 同期して、必要なら品質チェックを始める */
  const refresh = useCallback(async () => {
    if (!services) return;
    setSyncing(true);
    try {
      const summary = await services.sync.sync();
      setLastSync(summary);
      setPermission(summary.permission);
      if (summary.status === 'no_permission') {
        setPhase((p) => (p === 'main' ? 'permission' : p));
        return;
      }
      bump();
      if (autoRef.current) void services.runner.start();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }, [services, bump]);

  // メイン画面に入ったら同期。写真ライブラリが変わったら同期し直す
  useEffect(() => {
    if (phase !== 'main' || !services) return;
    void refresh();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unwatch = services.repo.watchLibraryChanges(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 800);
    });
    return () => {
      unwatch();
      if (timer) clearTimeout(timer);
    };
  }, [phase, services, refresh]);

  // 解析の進み具合を画面に反映（10枚ごと・終わったとき）
  useEffect(() => {
    if (!services) return;
    let last = 0;
    return services.runner.subscribe((s) => {
      if (s.status !== 'running' || s.processed - last >= 10) {
        last = s.processed;
        bump();
      }
    });
  }, [services, bump]);

  // アプリが裏に回ったら解析を止め、戻ってきたら許可を確かめて同期する
  useEffect(() => {
    if (!services || Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void services.repo.getPermissionState().then((p) => {
          setPermission(p);
          if (hasAccess(p)) {
            setPhase((ph) => (ph === 'permission' ? 'main' : ph));
            void refresh();
          } else {
            setPhase((ph) => (ph === 'main' ? 'permission' : ph));
          }
        });
      } else {
        void services.runner.pause('アプリを閉じたため一時停止しました');
      }
    });
    return () => sub.remove();
  }, [services, refresh]);

  const value = useMemo<AppContextValue>(() => {
    const s = services;
    return {
      phase,
      error,
      permission,
      dataVersion,
      syncing,
      lastSync,
      autoAnalysis,
      isWeb: Platform.OS === 'web',
      demoEnabled,
      services: s,
      canChangeSelection: !!s && s.repo.canChangeSelection(permission),

      async completeOnboarding() {
        if (!s) return;
        await s.db.setSetting(SETTINGS.onboardingDone, '1');
        setPhase(hasAccess(permission) ? 'main' : 'permission');
      },

      async requestPermission() {
        if (!s) return;
        const p = await s.repo.requestPermission();
        setPermission(p);
        if (hasAccess(p)) setPhase('main');
      },

      async changeSelection() {
        if (!s) return;
        try {
          await s.repo.changeSelection();
        } catch {
          // 選択画面を出せない OS では何もしない
        }
        const p = await s.repo.getPermissionState();
        setPermission(p);
        if (hasAccess(p)) {
          setPhase('main');
          await refresh();
        }
      },

      openOsSettings() {
        void Linking.openSettings().catch(() => {});
      },

      refresh,

      async toggleFavorite(photoId, v) {
        if (!s) return;
        await s.db.setFavorite(photoId, v);
        bump();
      },

      async setAutoAnalysis(v) {
        if (!s) return;
        autoRef.current = v;
        setAutoAnalysisState(v);
        await s.db.setSetting(SETTINGS.autoAnalysis, v ? '1' : '0');
        if (v) void s.runner.start();
      },

      async setDemoEnabled(v) {
        if (!s || s.repo.platform !== 'web') return;
        (s.repo as WebPhotoRepository).setDemoEnabled(v);
        setDemoEnabledState(v);
        await s.db.setSetting(SETTINGS.webDemo, v ? '1' : '0');
        const p = await s.repo.getPermissionState();
        setPermission(p);
        if (hasAccess(p)) {
          setPhase('main');
          await refresh();
        } else {
          setPhase('permission');
        }
      },

      async resetAppData() {
        if (!s) return;
        await s.runner.pause('データを削除しています');
        await s.db.resetAll();
        // 初回案内は済んだことにして、写真の参照情報だけ作り直す
        await s.db.setSetting(SETTINGS.onboardingDone, '1');
        await s.db.setSetting(SETTINGS.autoAnalysis, autoRef.current ? '1' : '0');
        if (s.repo.platform === 'web') await s.db.setSetting(SETTINGS.webDemo, demoEnabled ? '1' : '0');
        setLastSync(null);
        bump();
        await refresh();
      },

      retry() {
        setAttempt((a) => a + 1);
      },
    };
  }, [services, phase, error, permission, dataVersion, syncing, lastSync, autoAnalysis, demoEnabled, refresh, bump]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** 解析の状態（AnalysisRunner）を画面で使う */
export function useRunnerState() {
  const { services } = useApp();
  const [state, setState] = useState(() => services?.runner.getState() ?? { status: 'idle' as const, processed: 0, pauseReason: null });
  useEffect(() => {
    if (!services) return;
    setState(services.runner.getState());
    return services.runner.subscribe(setState);
  }, [services]);
  return state;
}
