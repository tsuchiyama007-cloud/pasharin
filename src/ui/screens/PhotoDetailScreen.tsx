/** 写真の詳細（大きな表示・撮影日時・お気に入り・品質チェックの結果） */
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ageAt, formatAge } from '../../domain/age';
import { formatDateTime } from '../../domain/dateGrouping';
import { QUALITY_LABEL_TEXT } from '../../domain/quality';
import type { AlbumSummary, AnalysisRecord, PhotoGroupInfo, PhotoRecord } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Button, Card, Chip, EmptyState, Loading, Notice } from '../components/basics';
import { ScreenHeader } from '../components/frame';
import { AlbumPickerSheet } from '../components/modals';
import { useChildren, useDisplayUri } from '../components/PhotoGrid';
import { GROUP_TYPE_TEXT } from './SimilarScreens';
import { useNav } from '../navigation';
import { colors, font, radius, space } from '../theme';

export function PhotoDetailScreen({ photoId }: { photoId: number }) {
  const app = useApp();
  const nav = useNav();
  const [photo, setPhoto] = useState<PhotoRecord | null | undefined>(undefined);
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);

  useEffect(() => {
    let alive = true;
    const db = app.services?.db;
    if (!db) return;
    Promise.all([db.getPhoto(photoId), db.getAnalysis(photoId)]).then(
      ([p, a]) => {
        if (!alive) return;
        setPhoto(p);
        setAnalysis(a);
      },
      () => alive && setPhoto(null),
    );
    return () => {
      alive = false;
    };
  }, [app.services, app.dataVersion, app.analysisVersion, photoId]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title={photo ? formatDateTime(photo.createdAt) : '写真'} subtitle={photo?.filename ?? undefined} onBack={() => nav.back()} />
      {photo === undefined ? (
        <Loading />
      ) : photo === null ? (
        <EmptyState emoji="🔍" title="写真が見つかりません" message="削除されたか、アクセスできなくなった可能性があります。" />
      ) : (
        <Detail photo={photo} analysis={analysis} />
      )}
    </View>
  );
}

/** この写真に付いているアルバム・子ども・似ている写真のグループ */
function usePhotoLinks(photoId: number) {
  const { services, dataVersion, analysisVersion } = useApp();
  const [links, setLinks] = useState<{ albumIds: number[]; childIds: number[]; group: PhotoGroupInfo | null; albums: AlbumSummary[] }>({
    albumIds: [],
    childIds: [],
    group: null,
    albums: [],
  });
  useEffect(() => {
    let alive = true;
    const db = services?.db;
    if (!db) return;
    Promise.all([db.getAlbumIdsForPhoto(photoId), db.getChildIdsForPhoto(photoId), db.getGroupForPhoto(photoId), db.listAlbums()]).then(
      ([albumIds, childIds, group, albums]) => alive && setLinks({ albumIds, childIds, group, albums }),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [services, dataVersion, analysisVersion, photoId]);
  return links;
}

function Detail({ photo, analysis }: { photo: PhotoRecord; analysis: AnalysisRecord | null }) {
  const app = useApp();
  const nav = useNav();
  const uri = useDisplayUri(photo.assetId);
  const [imageFailed, setImageFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const links = usePhotoLinks(photo.id);
  const children = useChildren();
  const db = app.services?.db;
  const albumNames = links.albums.filter((a) => links.albumIds.includes(a.id)).map((a) => a.title);
  const { width, height } = useWindowDimensions();
  const w = Math.min(width, 900);
  const aspect = photo.width && photo.height ? photo.width / photo.height : 4 / 3;
  const imgH = Math.min(w / aspect, height * 0.6);
  const unavailable = photo.availability !== 'available' || uri === null || imageFailed;
  const q = analysis?.status === 'completed' ? analysis.result : null;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }} testID="photo-detail">
      <View style={[styles.imageBox, { height: imgH, width: w }]}>
        {uri && !imageFailed ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            accessibilityLabel={photo.filename ?? '写真'}
            onError={() => setImageFailed(true)}
          />
        ) : unavailable ? (
          <Text style={styles.unavailable}>この写真は参照できません</Text>
        ) : null}
      </View>

      <View style={styles.body}>
        {unavailable ? (
          <Notice tone="warning">
            写真が削除されたか、アクセスの許可がなくなった可能性があります。アプリ内の記録（お気に入り・チェック結果）は残しています。
          </Notice>
        ) : null}

        <Button
          label={photo.isFavorite ? '★ お気に入りから外す' : '☆ お気に入りに追加'}
          kind={photo.isFavorite ? 'secondary' : 'primary'}
          onPress={() => void app.toggleFavorite(photo.id, !photo.isFavorite)}
          testID="favorite-toggle"
        />

        <Card>
          <Text style={styles.cardTitle}>アルバム</Text>
          <Text style={styles.muted}>{albumNames.length ? albumNames.join('、') : 'どのアルバムにも入っていません'}</Text>
          <Button label="アルバムに追加・外す" kind="secondary" onPress={() => setPicking(true)} style={{ marginTop: space.md }} testID="open-album-picker" />
        </Card>

        <Card>
          <Text style={styles.cardTitle}>写っている子ども</Text>
          {children.length === 0 ? (
            <Text style={styles.muted}>「アルバム」タブで子どもを登録すると、ここで名前を付けられます。</Text>
          ) : (
            <>
              <View style={styles.labelRow}>
                {children.map((c) => {
                  const on = links.childIds.includes(c.id);
                  return (
                    <Chip
                      key={c.id}
                      label={`${on ? '✓ ' : ''}${c.displayName}`}
                      selected={on}
                      onPress={async () => {
                        await db?.setPhotoChild(c.id, photo.id, !on, Date.now());
                        app.notifyDataChanged();
                      }}
                    />
                  );
                })}
              </View>
              {children
                .filter((c) => c.birthday && photo.createdAt != null)
                .map((c) => {
                  const age = formatAge(ageAt(c.birthday!, photo.createdAt!));
                  return (
                    <Text key={c.id} style={styles.age} testID={`age-${c.id}`}>
                      {c.displayName}：{age ? `この写真のとき ${age}` : '生まれる前の写真'}
                    </Text>
                  );
                })}
            </>
          )}
        </Card>

        {links.group ? (
          <Pressable
            testID="open-photo-group"
            accessibilityRole="button"
            onPress={() => nav.push({ name: 'group', groupId: links.group!.groupId })}
            style={({ pressed }) => [pressed && { opacity: 0.75 }]}
          >
            <Notice>
              {links.group.isBest ? '👑 ' : ''}
              {GROUP_TYPE_TEXT[links.group.type]}が{links.group.count}枚あります。
              {links.group.isBest ? 'この写真がおすすめです。' : 'おすすめの写真と見比べられます。'} ›
            </Notice>
          </Pressable>
        ) : null}

        <Card>
          <Text style={styles.cardTitle}>品質チェック</Text>
          {q ? (
            <>
              <View style={styles.labelRow}>
                {q.labels.map((l) => (
                  <View key={l} style={[styles.badge, l === 'ok' ? styles.badgeOk : styles.badgeWarn]}>
                    <Text style={styles.badgeText} testID={`quality-${l}`}>
                      {QUALITY_LABEL_TEXT[l]}
                    </Text>
                  </View>
                ))}
              </View>
              <InfoRow label="見返しやすさ" value={`${q.score} / 100`} />
              <InfoRow label="明るさ" value={`${q.brightness}（0〜255）`} />
              <InfoRow label="くっきり度" value={String(q.sharpness)} />
              <Text style={styles.note}>判定は目安です。写真が変更・削除されることはありません。</Text>
            </>
          ) : analysis?.status === 'failed' ? (
            <Text style={styles.muted}>チェックできませんでした（{analysis.error}）</Text>
          ) : photo.mediaType !== 'image' ? (
            <Text style={styles.muted}>動画はチェックの対象外です。</Text>
          ) : (
            <Text style={styles.muted}>まだチェックしていません。「整理」画面から進められます。</Text>
          )}
        </Card>

        <Card>
          <Text style={styles.cardTitle}>写真の情報</Text>
          <InfoRow label="撮影日時" value={formatDateTime(photo.createdAt)} />
          <InfoRow label="大きさ" value={photo.width && photo.height ? `${photo.width} × ${photo.height}` : '不明'} />
          <InfoRow label="ファイル名" value={photo.filename ?? '不明'} />
        </Card>
      </View>
      <AlbumPickerSheet
        visible={picking}
        albums={links.albums}
        selected={links.albumIds}
        onClose={() => setPicking(false)}
        onToggle={async (albumId, on) => {
          await db?.setPhotoInAlbum(albumId, photo.id, on, Date.now());
          app.notifyDataChanged();
        }}
        onCreate={async (title) => {
          if (!db) return;
          const id = await db.createAlbum(title, Date.now());
          await db.setPhotoInAlbum(id, photo.id, true, Date.now());
          app.notifyDataChanged();
        }}
      />
    </ScrollView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} selectable>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  imageBox: { backgroundColor: '#1F1A18', alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  unavailable: { color: '#fff', fontSize: font.sm },
  body: { padding: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  cardTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text, marginBottom: space.sm },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm },
  badge: { borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs },
  badgeOk: { backgroundColor: colors.accentSoft },
  badgeWarn: { backgroundColor: colors.warningSoft },
  badgeText: { fontSize: font.sm, fontWeight: '800', color: colors.text },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: space.md },
  infoLabel: { fontSize: font.sm, color: colors.textSub },
  infoValue: { fontSize: font.sm, color: colors.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  note: { fontSize: font.xs, color: colors.textSub, marginTop: space.md },
  muted: { fontSize: font.sm, color: colors.textSub, lineHeight: 20 },
  age: { fontSize: font.sm, color: colors.accent, fontWeight: '700', marginTop: space.xs },
});
