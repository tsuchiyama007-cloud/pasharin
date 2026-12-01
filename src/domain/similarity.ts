/**
 * 似ている写真（類似写真・連写）のグループ分けと、ベストショット候補の選び方（TECHNICAL_DESIGN 7.1）。
 *
 * 考え方：
 * - 撮影時刻が近い（MAX_GAP_MS 以内）写真を順に見て、見た目のハッシュ（dHash）が近ければ同じグループにする
 * - グループの最初の写真ともあまり離れていないことを確かめる（少しずつ変わる写真が延々とつながらないように）
 * - 2枚以上のグループだけを残す。どの写真も間隔 BURST_GAP_MS 以内なら「連写」
 * - 品質チェックの点数がいちばん高い写真を「おすすめ」にする（同点なら後に撮った方）
 *
 * 判定は目安。写真の削除や変更はしない。
 */
import { hammingDistance } from './quality';

export const SIMILARITY = {
  /** 前の写真との撮影間隔がこれ以内なら比べる */
  MAX_GAP_MS: 5 * 60_000,
  /** 前の写真と dHash の違いがこれ以下なら似ている（64ビット中） */
  MAX_DISTANCE: 12,
  /** グループの最初の写真との違いの上限 */
  MAX_DISTANCE_FROM_FIRST: 16,
  /** どの写真の間隔もこれ以内なら「連写」 */
  BURST_GAP_MS: 3_000,
} as const;

export interface AnalyzedPhoto {
  photoId: number;
  createdAt: number | null;
  dHash: string;
  score: number;
}

export interface SimilarGroup {
  type: 'similar' | 'burst';
  items: { photoId: number; score: number; isBest: boolean }[];
}

export function groupSimilarPhotos(photos: AnalyzedPhoto[]): SimilarGroup[] {
  const dated = photos
    .filter((p) => p.createdAt != null && /^[0-9a-f]{16}$/.test(p.dHash))
    .sort((a, b) => a.createdAt! - b.createdAt! || a.photoId - b.photoId);

  const groups: SimilarGroup[] = [];
  let current: AnalyzedPhoto[] = [];
  const close = () => {
    if (current.length >= 2) groups.push(toGroup(current));
    current = [];
  };

  for (const p of dated) {
    const prev = current[current.length - 1];
    if (
      prev &&
      p.createdAt! - prev.createdAt! <= SIMILARITY.MAX_GAP_MS &&
      hammingDistance(prev.dHash, p.dHash) <= SIMILARITY.MAX_DISTANCE &&
      hammingDistance(current[0].dHash, p.dHash) <= SIMILARITY.MAX_DISTANCE_FROM_FIRST
    ) {
      current.push(p);
    } else {
      close();
      current = [p];
    }
  }
  close();
  return groups;
}

function toGroup(items: AnalyzedPhoto[]): SimilarGroup {
  let best = items[0];
  for (const p of items) if (p.score >= best.score) best = p; // 同点なら後の写真
  const burst = items.every((p, i) => i === 0 || p.createdAt! - items[i - 1].createdAt! <= SIMILARITY.BURST_GAP_MS);
  return {
    type: burst ? 'burst' : 'similar',
    items: items.map((p) => ({ photoId: p.photoId, score: p.score, isBest: p === best })),
  };
}

/** グループ分けをやり直す必要があるかを判断するための目印（解析済みの写真の集合が変わったら変わる） */
export function groupingSignature(photos: AnalyzedPhoto[]): string {
  let h = 0;
  for (const p of photos) {
    const s = `${p.photoId}:${p.dHash}:${p.score}:${p.createdAt ?? ''}`;
    for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  }
  return `${photos.length}:${(h >>> 0).toString(16)}`;
}
