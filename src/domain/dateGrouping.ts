/**
 * 撮影日時で写真をまとめる（日別・月別・年別）。
 * 表示は端末のタイムゾーンで行う。撮影日時が分からない写真は「日付不明」にまとめる。
 */

export type GroupUnit = 'day' | 'month' | 'year';

export interface DatedItem {
  createdAt: number | null;
}

export interface DateGroup<T> {
  /** 並べ替え・重複判定用のキー（例：2026-11-30／2026-11／2026／unknown） */
  key: string;
  /** 画面に出す見出し（例：2026年11月30日（月）） */
  title: string;
  items: T[];
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const pad = (n: number) => String(n).padStart(2, '0');

export function groupKey(createdAt: number | null, unit: GroupUnit): string {
  if (createdAt == null || !Number.isFinite(createdAt)) return 'unknown';
  const d = new Date(createdAt);
  const y = d.getFullYear();
  if (unit === 'year') return `${y}`;
  if (unit === 'month') return `${y}-${pad(d.getMonth() + 1)}`;
  return `${y}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function groupTitle(key: string): string {
  if (key === 'unknown') return '日付不明';
  const [y, m, d] = key.split('-').map(Number);
  if (m == null) return `${y}年`;
  if (d == null) return `${y}年${m}月`;
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日（${weekday}）`;
}

/**
 * 並び順（新しい順など）を保ったまま、隣り合う同じ日付の写真をまとめる。
 * DB からページごとに読み込んだ写真を渡しても、境目で同じ見出しが二重にならないよう
 * `previous` に前回の結果を渡せる。
 */
export function groupByDate<T extends DatedItem>(items: T[], unit: GroupUnit, previous: DateGroup<T>[] = []): DateGroup<T>[] {
  const groups = previous.map((g) => ({ ...g, items: [...g.items] }));
  for (const item of items) {
    const key = groupKey(item.createdAt, unit);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, title: groupTitle(key), items: [item] });
    }
  }
  return groups;
}

/** 「2026年11月30日 14:05」の形にする（写真詳細用） */
export function formatDateTime(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return '日付不明';
  const d = new Date(ms);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
