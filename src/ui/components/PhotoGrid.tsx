/**
 * 写真のサムネイル一覧（日付ごとの見出し付き）。
 * DB からページごとに読み込み、下までスクロールすると続きを読む（1万〜5万枚でも一度に全部読まない）。
 * サムネイルは OS の写真を直接表示する（アプリにコピーしない）。
 */
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { groupByDate, type GroupUnit } from '../../domain/dateGrouping';
import type { PhotoFilter, PhotoRecord } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { useNav } from '../navigation';
import { colors, font, space } from '../theme';

export const PAGE_SIZE = 120;
const GAP = 3;

/** 写真1枚の表示用 URI を取る */
export function useDisplayUri(assetId: string): string | null | undefined {
  const { services } = useApp();
  const [uri, setUri] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setUri(undefined);
    services?.repo.getDisplayUri(assetId).then(
      (u) => alive && setUri(u),
      () => alive && setUri(null),
    );
    return () => {
      alive = false;
    };
  }, [services, assetId]);
  return uri;
}

export const PhotoThumb = memo(function PhotoThumb({ photo, size, onPress }: { photo: PhotoRecord; size: number; onPress?: () => void }) {
  const uri = useDisplayUri(photo.assetId);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={`${photo.filename ?? '写真'}${photo.isFavorite ? '（お気に入り）' : ''}`}
      style={{ width: size, height: size, backgroundColor: colors.placeholder, borderRadius: 4, overflow: 'hidden' }}
    >
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={photo.assetId} transition={120} />
      ) : uri === null ? (
        <View style={styles.missing}>
          <Text style={styles.missingText}>参照不可</Text>
        </View>
      ) : null}
      {photo.isFavorite ? (
        <Text style={styles.star} accessible={false}>
          ★
        </Text>
      ) : null}
    </Pressable>
  );
});

/** 写真をページごとに読み込む */
export function usePhotoPages(filter: PhotoFilter) {
  const { services, dataVersion } = useApp();
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(0);
  const busyRef = useRef(false);
  const filterKey = JSON.stringify(filter);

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
  }, [services, dataVersion, filterKey]);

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

type Row = { type: 'header'; key: string; title: string; count: number } | { type: 'row'; key: string; photos: PhotoRecord[] };

export function PhotoGrid(props: {
  filter: PhotoFilter;
  unit?: GroupUnit;
  header?: ReactElement;
  empty: ReactElement;
  testID?: string;
}) {
  const { filter, unit = 'day', header, empty, testID } = props;
  const { photos, total, loading, error, loadMore } = usePhotoPages(filter);
  const { width } = useWindowDimensions();
  const nav = useNav();
  const contentWidth = Math.min(width, 1100) - space.md * 2;
  const columns = Math.max(3, Math.min(8, Math.floor(contentWidth / 110)));
  const size = Math.floor((contentWidth - GAP * (columns - 1)) / columns);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const g of groupByDate(photos, unit)) {
      out.push({ type: 'header', key: `h-${g.key}`, title: g.title, count: g.items.length });
      for (let i = 0; i < g.items.length; i += columns) {
        out.push({ type: 'row', key: `r-${g.key}-${g.items[i].id}`, photos: g.items.slice(i, i + columns) });
      }
    }
    return out;
  }, [photos, unit, columns]);

  const renderItem = useCallback(
    ({ item }: { item: Row }) =>
      item.type === 'header' ? (
        <View style={styles.header}>
          <Text style={styles.headerText} accessibilityRole="header">
            {item.title}
          </Text>
          <Text style={styles.headerCount}>{item.count}枚</Text>
        </View>
      ) : (
        <View style={[styles.row, { gap: GAP }]}>
          {item.photos.map((p) => (
            <PhotoThumb key={p.id} photo={p} size={size} onPress={() => nav.push({ name: 'photo', photoId: p.id })} />
          ))}
        </View>
      ),
    [size, nav],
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
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ListFooterComponent={
        total != null && photos.length < total ? <ActivityIndicator style={{ margin: space.lg }} color={colors.primary} /> : <View style={{ height: space.xl }} />
      }
      onEndReached={loadMore}
      onEndReachedThreshold={1.5}
      initialNumToRender={12}
      windowSize={9}
      contentContainerStyle={[styles.content, { width: contentWidth + space.md * 2 }, rows.length === 0 && { flexGrow: 1 }]}
      style={{ alignSelf: 'stretch' }}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.md, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: space.lg, paddingBottom: space.sm },
  headerText: { fontSize: font.md, fontWeight: '800', color: colors.text },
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
});

