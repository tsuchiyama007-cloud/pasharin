/**
 * 写真のサムネイル一覧（日付ごとの見出し付き）。
 * DB からページごとに読み込み、下までスクロールすると続きを読む（1万〜5万枚でも一度に全部読まない）。
 * サムネイルは OS の写真を直接表示する（アプリにコピーしない）。
 */
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ageAt, formatAge } from '../../domain/age';
import { groupByDate, type GroupUnit } from '../../domain/dateGrouping';
import type { ChildSummary, PhotoFilter, PhotoRecord } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { useNav } from '../navigation';
import { colors, font, space } from '../theme';
import type { PhotoSelection } from './selection';

export const PAGE_SIZE = 120;
const GAP = 3;

/** 写真1枚の表示用 URI（すぐに決まる） */
export function useDisplayUri(assetId: string): string | null {
  const { services } = useApp();
  return services?.repo.getDisplayUri(assetId) ?? null;
}

export const PhotoThumb = memo(function PhotoThumb(props: {
  photo: PhotoRecord;
  size: number;
  onPress?: () => void;
  onLongPress?: () => void;
  badge?: string;
  /** 選択モード：undefined なら選択モードではない */
  selected?: boolean;
  /** 選べない写真に出す文字（「追加済み」など） */
  disabledLabel?: string;
}) {
  const { photo, size, onPress, onLongPress, badge, selected, disabledLabel } = props;
  const selectMode = selected !== undefined || !!disabledLabel;
  const uri = useDisplayUri(photo.assetId);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole={selectMode ? 'checkbox' : 'imagebutton'}
      accessibilityState={selectMode ? { checked: !!selected, disabled: !!disabledLabel } : undefined}
      accessibilityLabel={`${photo.filename ?? '写真'}${photo.isFavorite ? '（お気に入り）' : ''}${badge ? '（おすすめ）' : ''}${disabledLabel ? `（${disabledLabel}）` : ''}`}
      style={{ width: size, height: size, backgroundColor: colors.placeholder, borderRadius: 8, overflow: 'hidden' }}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          recyclingKey={photo.assetId}
          transition={80}
          cachePolicy="memory-disk"
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={styles.missing}>
          <Text style={styles.missingText}>参照不可</Text>
        </View>
      )}
      {photo.isFavorite ? (
        <Text style={styles.star} accessible={false}>
          ★
        </Text>
      ) : null}
      {selectMode ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, selected && styles.selectedShade, disabledLabel ? styles.disabledShade : null]}>
          {disabledLabel ? (
            <Text style={styles.disabledText}>{disabledLabel}</Text>
          ) : (
            <View style={[styles.check, selected && styles.checkOn]}>{selected ? <Text style={styles.checkMark}>✓</Text> : null}</View>
          )}
        </View>
      ) : null}
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText} accessible={false}>
            {badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
});

/** 品質チェックの結果に左右される絞り込みか（解析が進んだら読み直す必要がある） */
const dependsOnAnalysis = (f: PhotoFilter) => f.kind === 'quality' || f.kind === 'group' || (f.kind === 'search' && !!f.criteria.label);

/** 写真をページごとに読み込む */
export function usePhotoPages(filter: PhotoFilter) {
  const { services, dataVersion, analysisVersion } = useApp();
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(0);
  const busyRef = useRef(false);
  const filterKey = JSON.stringify(filter);
  const version = dependsOnAnalysis(filter) ? `${dataVersion}:${analysisVersion}` : String(dataVersion);

  // データが変わったら、今まで読んだ枚数ぶんを読み直す（スクロール位置を保つ）
  useEffect(() => {
    if (!services) return;
    let alive = true;
    const f = JSON.parse(filterKey) as PhotoFilter;
    const limit = Math.max(PAGE_SIZE, loadedRef.current);
    (async () => {
      try {
        const [list, count] = await Promise.all([services.db.listPhotos({ filter: f, limit, offset: 0 }), services.db.countPhotos(f)]);
        if (!alive) return;
        loadedRef.current = list.length;
        setPhotos(list);
        setTotal(count);
        setError(null);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [services, version, filterKey]);

  // 絞り込みが変わったら、読んだ枚数を数え直す
  useEffect(() => {
    loadedRef.current = 0;
  }, [filterKey]);

  const loadMore = useCallback(async () => {
    if (!services || busyRef.current || total == null || loadedRef.current >= total) return;
    busyRef.current = true;
    try {
      const more = await services.db.listPhotos({ filter: JSON.parse(filterKey), limit: PAGE_SIZE, offset: loadedRef.current });
      loadedRef.current += more.length;
      setPhotos((p) => [...p, ...more]);
    } finally {
      busyRef.current = false;
    }
  }, [services, total, filterKey]);

  return { photos, total, loading, error, loadMore };
}

/** 登録した子ども（画面で年齢を出すため） */
export function useChildren(): ChildSummary[] {
  const { services, dataVersion } = useApp();
  const [children, setChildren] = useState<ChildSummary[]>([]);
  useEffect(() => {
    let alive = true;
    services?.db.listChildren().then((c) => alive && setChildren(c), () => {});
    return () => {
      alive = false;
    };
  }, [services, dataVersion]);
  return children;
}

/** 見出しに添える年齢（誕生日を登録した子ども、最大2人） */
export function agesText(children: ChildSummary[], at: number | null): string | null {
  if (at == null) return null;
  const parts = children
    .filter((c) => c.birthday)
    .map((c) => {
      const age = formatAge(ageAt(c.birthday!, at));
      return age ? `${c.displayName} ${age}` : null;
    })
    .filter(Boolean)
    .slice(0, 2);
  return parts.length ? parts.join('・') : null;
}

type Row =
  | { type: 'header'; key: string; title: string; sub: string | null; count: number; ids: number[] }
  | { type: 'row'; key: string; photos: PhotoRecord[] };

export function PhotoGrid(props: {
  filter: PhotoFilter;
  unit?: GroupUnit;
  header?: ReactElement;
  empty: ReactElement;
  testID?: string;
  /** 複数選択（usePhotoSelection） */
  selection?: PhotoSelection;
}) {
  const { filter, unit = 'day', header, empty, testID, selection } = props;
  const { photos, total, loading, error, loadMore } = usePhotoPages(filter);
  const app = useApp();
  const children = useChildren();
  const { width } = useWindowDimensions();
  const nav = useNav();
  const contentWidth = Math.min(width, 1100) - space.md * 2;
  const columns = Math.max(3, Math.min(8, Math.floor(contentWidth / 110)));
  const size = Math.floor((contentWidth - GAP * (columns - 1)) / columns);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const g of groupByDate(photos, unit)) {
      const sub = unit === 'year' ? null : agesText(children, g.items[g.items.length - 1].createdAt);
      out.push({ type: 'header', key: `h-${g.key}`, title: g.title, sub, count: g.items.length, ids: g.items.map((p) => p.id) });
      for (let i = 0; i < g.items.length; i += columns) {
        out.push({ type: 'row', key: `r-${g.key}-${g.items[i].id}`, photos: g.items.slice(i, i + columns) });
      }
    }
    return out;
  }, [photos, unit, columns, children]);

  const sel = selection;
  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.type === 'header') {
        const selectable = sel?.active ? item.ids.filter((id) => !sel.disabled.has(id)) : [];
        const allOn = selectable.length > 0 && selectable.every((id) => sel!.selected.has(id));
        return (
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerText} accessibilityRole="header">
                {item.title}
              </Text>
              {item.sub ? <Text style={styles.headerSub}>{item.sub}</Text> : null}
            </View>
            {sel?.active && selectable.length ? (
              <Text
                style={styles.selectAll}
                accessibilityRole="button"
                onPress={() => sel.setMany(selectable, !allOn)}
                testID={`select-all-${item.key}`}
              >
                {allOn ? '選択を外す' : 'すべて選択'}
              </Text>
            ) : (
              <Text style={styles.headerCount}>{item.count}枚</Text>
            )}
          </View>
        );
      }
      return (
        <View style={[styles.row, { gap: GAP }]}>
          {item.photos.map((p) => {
            const disabled = !!sel?.active && sel.disabled.has(p.id);
            return (
              <PhotoThumb
                key={p.id}
                photo={p}
                size={size}
                selected={sel?.active && !disabled ? sel.selected.has(p.id) : undefined}
                disabledLabel={disabled ? sel!.disabledLabel ?? '選べません' : undefined}
                onPress={() => (sel?.active ? sel.toggle(p.id) : nav.push({ name: 'photo', photoId: p.id }))}
                onLongPress={sel && !sel.active ? () => sel.start(p.id) : undefined}
              />
            );
          })}
        </View>
      );
    },
    [size, nav, sel],
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>写真を読み込めませんでした（{error}）</Text>
      </View>
    );
  }

  return (
    <FlatList
      testID={testID}
      data={rows}
      keyExtractor={(r) => r.key}
      renderItem={renderItem}
      extraData={sel}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ListFooterComponent={
        total != null && photos.length < total ? <ActivityIndicator style={{ margin: space.lg }} color={colors.primary} /> : <View style={{ height: space.xl }} />
      }
      onEndReached={loadMore}
      onEndReachedThreshold={1.5}
      // スクロール中は解析を待たせ、表示を優先する
      onScrollBeginDrag={app.markInteraction}
      onMomentumScrollEnd={app.markInteraction}
      onScroll={Platform.OS === 'web' ? app.markInteraction : undefined}
      scrollEventThrottle={250}
      initialNumToRender={10}
      maxToRenderPerBatch={6}
      updateCellsBatchingPeriod={30}
      windowSize={7}
      removeClippedSubviews={Platform.OS === 'android'}
      contentContainerStyle={[styles.content, { width: contentWidth + space.md * 2 }, rows.length === 0 && { flexGrow: 1 }]}
      style={{ alignSelf: 'stretch' }}
    />
  );
}

/** 見出しなしで写真を並べる（似ている写真のグループなど、少ない枚数用） */
export function SimpleGrid(props: { photos: PhotoRecord[]; badges?: Record<number, string>; maxWidth?: number }) {
  const { width } = useWindowDimensions();
  const nav = useNav();
  const contentWidth = Math.min(width, props.maxWidth ?? 720) - space.lg * 2;
  const columns = Math.max(3, Math.min(6, Math.floor(contentWidth / 110)));
  const size = Math.floor((contentWidth - GAP * (columns - 1)) / columns) - 1;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      {props.photos.map((p) => (
        <PhotoThumb key={p.id} photo={p} size={size} badge={props.badges?.[p.id]} onPress={() => nav.push({ name: 'photo', photoId: p.id })} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.md, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: space.lg, paddingBottom: space.sm, gap: space.sm },
  headerText: { fontSize: font.md, fontWeight: '800', color: colors.text },
  headerSub: { fontSize: font.xs, color: colors.accent, fontWeight: '700', marginTop: 2 },
  headerCount: { fontSize: font.xs, color: colors.textSub },
  row: { flexDirection: 'row', marginBottom: GAP },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  error: { color: colors.danger, fontSize: font.sm, textAlign: 'center' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  missingText: { fontSize: 10, color: colors.textSub },
  star: {
    position: 'absolute',
    right: 4,
    bottom: 2,
    color: colors.star,
    fontSize: 16,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowRadius: 3,
  },
  badge: {
    position: 'absolute',
    left: 4,
    top: 4,
    backgroundColor: colors.star,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: { fontSize: 11, fontWeight: '900', color: colors.text },
  selectedShade: { backgroundColor: 'rgba(232, 105, 92, 0.28)', borderWidth: 3, borderColor: colors.primary, borderRadius: 8 },
  disabledShade: { backgroundColor: 'rgba(255, 255, 255, 0.6)', alignItems: 'center', justifyContent: 'center' },
  disabledText: { fontSize: 11, fontWeight: '800', color: colors.text, backgroundColor: colors.surface, paddingHorizontal: 6, borderRadius: 999, overflow: 'hidden' },
  check: {
    position: 'absolute',
    right: 5,
    top: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: 'rgba(0,0,0,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: colors.primary, borderColor: '#fff' },
  checkMark: { color: '#fff', fontWeight: '900', fontSize: 14, lineHeight: 16 },
  selectAll: { fontSize: font.sm, fontWeight: '800', color: colors.primaryDark, paddingVertical: space.xs, paddingHorizontal: space.sm },
});
