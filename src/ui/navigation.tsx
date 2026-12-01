/**
 * 画面の切り替え（下のタブ＋上に重ねる画面）。
 * 画面数が少ないため、ライブラリを使わずに小さく作っている。Android の戻るボタンにも対応。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

import type { PhotoFilter } from '../domain/types';

export type TabName = 'home' | 'photos' | 'albums' | 'organize' | 'settings';

export type Route =
  | { name: 'photo'; photoId: number }
  | { name: 'filtered'; filter: PhotoFilter; title: string }
  | { name: 'favorites' }
  | { name: 'album'; albumId: number }
  | { name: 'albumAdd'; albumId: number }
  | { name: 'child'; childId: number }
  | { name: 'groups' }
  | { name: 'group'; groupId: number }
  | { name: 'search' };

interface Nav {
  tab: TabName;
  stack: Route[];
  setTab(tab: TabName): void;
  push(route: Route): void;
  back(): boolean;
}

const NavCtx = createContext<Nav | null>(null);

export function useNav(): Nav {
  const v = useContext(NavCtx);
  if (!v) throw new Error('NavigationProvider の中で使ってください');
  return v;
}

export function NavigationProvider({ children }: { children: ReactNode }) {
  const [tab, setTabState] = useState<TabName>('home');
  const [stack, setStack] = useState<Route[]>([]);

  const back = useCallback(() => {
    if (stack.length > 0) {
      setStack((s) => s.slice(0, -1));
      return true;
    }
    if (tab !== 'home') {
      setTabState('home');
      return true;
    }
    return false;
  }, [stack.length, tab]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  }, [back]);

  const value = useMemo<Nav>(
    () => ({
      tab,
      stack,
      setTab: (t) => {
        setStack([]);
        setTabState(t);
      },
      push: (r) => setStack((s) => [...s, r]),
      back,
    }),
    [tab, stack, back],
  );

  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}
