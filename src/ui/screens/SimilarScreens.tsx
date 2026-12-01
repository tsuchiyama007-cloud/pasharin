/** 似ている写真（類似写真・連写）の一覧と、グループの中身（ベストショット候補） */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { formatDateTime } from '../../domain/dateGrouping';
import type { GroupMember, GroupSummary } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Card, EmptyState, Notice } from '../components/basics';
import { ScreenHeader } from '../components/frame';
import { PhotoThumb, SimpleGrid } from '../components/PhotoGrid';
import { useNav } from '../navigation';
import { colors, font, space } from '../theme';

const PAGE = 30;
export const GROUP_TYPE_TEXT = { burst: '連写', similar: '似ている写真' } as const;

export function SimilarGroupsScreen() {
  const app = useApp();
  const nav = useNav();
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const { width } = useWindowDimensions();
  const thumb = Math.min(76, Math.floor((Math.min(width, 720) - space.lg * 4 - space.xs * 4) / 5));

  useEffect(() => {
    let alive = true;
    const db = app.services?.db;
    if (!db) return;
    Promise.all([db.listGroups(PAGE, 0), db.countGroups()]).then(
      ([g, n]) => {
        if (!alive) return;
        setGroups(g);
        setTotal(n);
      },
      () => alive && setGroups([]),
    );
    return () => {
      alive = false;
    };
  }, [app.services, app.dataVersion, app.analysisVersion]);

  const loadMore = useCallback(async () => {
    if (!app.services || !groups || groups.length >= total) return;
    const more = await app.services.db.listGroups(PAGE, groups.length);
    setGroups((g) => [...(g ?? []), ...more]);
  }, [app.services, groups, total]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="似ている写真" subtitle={groups ? `${total}組` : undefined} onBack={() => nav.back()} />
      {groups == null ? (
        <ActivityIndicator style={{ marginTop: space.xl }} color={colors.primary} />
      ) : (
        <FlatList
          testID="groups-list"
          data={groups}
          keyExtractor={(g) => String(g.id)}
          onEndReached={loadMore}
          onScrollBeginDrag={app.markInteraction}
          contentContainerStyle={styles.page}
          ListHeaderComponent={
            <Notice>連写や、続けて撮った似ている写真をまとめました。👑 は、ブレが少なく明るさがちょうどよい「おすすめ」の候補です（判定は目安。写真は削除されません）。</Notice>
          }
          ListEmptyComponent={
            <EmptyState
              emoji="🧩"
              title="似ている写真はまだありません"
              message="品質チェックが終わると、連写や似ている写真をここにまとめます。"
            />
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`group-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${GROUP_TYPE_TEXT[item.type]} ${item.count}枚`}
              onPress={() => nav.push({ name: 'group', groupId: item.id })}
              style={({ pressed }) => [pressed && { opacity: 0.75 }]}
            >
              <Card style={{ marginTop: space.md }}>
                <View style={styles.groupHead}>
                  <Text style={styles.groupTitle}>
                    {GROUP_TYPE_TEXT[item.type]}・{item.count}枚
                  </Text>
                  <Text style={styles.groupDate}>{formatDateTime(item.best?.createdAt ?? item.preview[0]?.createdAt ?? null)}</Text>
                </View>
                <View style={styles.previewRow}>
                  {item.preview.map((p) => (
                    <PhotoThumb key={p.id} photo={p} size={thumb} badge={item.best?.id === p.id ? '👑' : undefined} onPress={() => nav.push({ name: 'group', groupId: item.id })} />
                  ))}
                </View>
              </Card>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

export function GroupDetailScreen({ groupId }: { groupId: number }) {
  const app = useApp();
  const nav = useNav();
  const [members, setMembers] = useState<GroupMember[] | null>(null);

  useEffect(() => {
    let alive = true;
    app.services?.db.getGroupMembers(groupId).then((m) => alive && setMembers(m), () => alive && setMembers([]));
    return () => {
      alive = false;
    };
  }, [app.services, app.dataVersion, app.analysisVersion, groupId]);

  const best = members?.find((m) => m.isBest);
  const badges = Object.fromEntries((members ?? []).map((m) => [m.photo.id, m.isBest ? `👑 ${m.score}点` : `${m.score}点`]));

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="似ている写真" subtitle={members ? `${members.length}枚` : undefined} onBack={() => nav.back()} />
      {members == null ? (
        <ActivityIndicator style={{ marginTop: space.xl }} color={colors.primary} />
      ) : members.length < 2 ? (
        <EmptyState emoji="🧩" title="このグループはもうありません" message="写真が削除されたか、まとめ直されました。" />
      ) : (
        <ScrollView contentContainerStyle={styles.page} testID="group-detail">
          {best ? (
            <Notice>
              👑 おすすめは {formatDateTime(best.photo.createdAt)} の写真です（見返しやすさ {best.score}点）。点数はブレの少なさと明るさから計算した目安です。
            </Notice>
          ) : null}
          <View style={{ marginTop: space.md }}>
            <SimpleGrid photos={members.map((m) => m.photo)} badges={badges} />
          </View>
          <Text style={styles.note}>写真を開くと、大きく見比べたり、お気に入りやアルバムに入れたりできます。写真はどれも削除されません。</Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: space.xxl },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.sm },
  groupTitle: { fontSize: font.md, fontWeight: '800', color: colors.text },
  groupDate: { fontSize: font.xs, color: colors.textSub },
  previewRow: { flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' },
  note: { fontSize: font.xs, color: colors.textSub, marginTop: space.lg, lineHeight: 18 },
});

