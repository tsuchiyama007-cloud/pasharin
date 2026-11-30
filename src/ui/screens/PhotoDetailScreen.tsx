/** 写真の詳細（大きな表示・撮影日時・お気に入り・品質チェックの結果） */
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { formatDateTime } from '../../domain/dateGrouping';
import { QUALITY_LABEL_TEXT } from '../../domain/quality';
import type { AnalysisRecord, PhotoRecord } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Button, Card, EmptyState, Loading, Notice } from '../components/basics';
import { ScreenHeader } from '../components/frame';
import { useDisplayUri } from '../components/PhotoGrid';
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
  }, [app.services, app.dataVersion, photoId]);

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

function Detail({ photo, analysis }: { photo: PhotoRecord; analysis: AnalysisRecord | null }) {
  const app = useApp();
  const uri = useDisplayUri(photo.assetId);
  const { width, height } = useWindowDimensions();
  const w = Math.min(width, 900);
  const aspect = photo.width && photo.height ? photo.width / photo.height : 4 / 3;
  const imgH = Math.min(w / aspect, height * 0.6);
  const unavailable = photo.availability !== 'available' || uri === null;
  const q = analysis?.status === 'completed' ? analysis.result : null;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }} testID="photo-detail">
      <View style={[styles.imageBox, { height: imgH, width: w }]}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel={photo.filename ?? '写真'} />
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
});
