/** ホーム・写真一覧・お気に入り・整理（品質チェック）・絞り込み一覧の画面 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, Pressable } from 'react-native';

import type { AnalysisStats } from '../../data/db/AppDatabase';
import type { GroupUnit } from '../../domain/dateGrouping';
import { QUALITY_LABEL_TEXT, QUALITY_MODEL_VERSION } from '../../domain/quality';
import type { PhotoFilter, PhotoRecord, QualityLabel } from '../../domain/types';
import { useApp, useRunnerState } from '../../state/AppContext';
import { Button, Card, Chip, EmptyState, Notice, ProgressBar, SectionTitle } from '../components/basics';
import { ScreenHeader } from '../components/frame';
import { Icon } from '../components/icons';
import { Dots, Mascot, SoftWave, Sparkle } from '../components/Mascot';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PhotoGrid, PhotoThumb } from '../components/PhotoGrid';
import { SelectToggle, SelectionBar, usePhotoSelection } from '../components/selection';
import { useNav } from '../navigation';
import { colors, font, radius, space } from '../theme';

/** 品質チェックの集計を読む */
function useAnalysisStats(): AnalysisStats | null {
  const { services, dataVersion, analysisVersion } = useApp();
  const [stats, setStats] = useState<AnalysisStats | null>(null);
  useEffect(() => {
    let alive = true;
    services?.db.getAnalysisStats(QUALITY_MODEL_VERSION).then((s) => alive && setStats(s), () => {});
    return () => {
      alive = false;
    };
  }, [services, dataVersion, analysisVersion]);
  return stats;
}

/** 似ている写真のグループ数 */
function useGroupCount(): number | null {
  const { services, dataVersion, analysisVersion } = useApp();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    services?.db.countGroups().then((c) => alive && setN(c), () => {});
    return () => {
      alive = false;
    };
  }, [services, dataVersion, analysisVersion]);
  return n;
}

/** 一部だけ許可のときの案内 */
function LimitedAccessNotice() {
  const app = useApp();
  if (app.isWeb) {
    return (
      <Notice
        action={<Button label="写真を追加する" kind="secondary" onPress={() => void app.changeSelection()} testID="add-photos" />}
      >
        ブラウザ版です。選んだ写真{app.demoEnabled ? 'とお試し写真' : ''}だけを表示しています。写真はこのブラウザの中だけで扱い、送信しません。
      </Notice>
    );
  }
  if (app.permission !== 'limited') return null;
  return (
    <Notice
      tone="warning"
      action={
        app.canChangeSelection ? (
          <Button label="見せる写真を追加・変更" kind="secondary" onPress={() => void app.changeSelection()} />
        ) : (
          <Button label="設定アプリを開く" kind="secondary" onPress={app.openOsSettings} />
        )
      }
    >
      一部の写真だけアクセスが許可されています。許可した写真だけを整理しています。
    </Notice>
  );
}

const ISSUE_LABELS: QualityLabel[] = ['maybe_blurry', 'too_dark', 'too_bright'];
const ISSUE_ICONS: Record<QualityLabel, string> = { ok: '👍', maybe_blurry: '🌀', too_dark: '🌙', too_bright: '☀️' };

export function HomeScreen() {
  const app = useApp();
  const nav = useNav();
  const stats = useAnalysisStats();
  const runner = useRunnerState();
  const [recent, setRecent] = useState<PhotoRecord[]>([]);
  const [counts, setCounts] = useState<{ all: number; fav: number } | null>(null);
  const { width } = useWindowDimensions();
  // 画面の余白（左右）とカードの内側の余白（左右）を引いた幅に、4枚並べる
  const contentWidth = Math.min(width, 720) - space.lg * 2 - space.lg * 2;
  const thumb = Math.floor((contentWidth - space.xs * 3) / 4) - 1;

  useEffect(() => {
    let alive = true;
    const db = app.services?.db;
    if (!db) return;
    Promise.all([db.listPhotos({ filter: { kind: 'all' }, limit: 8, offset: 0 }), db.countPhotos({ kind: 'all' }), db.countPhotos({ kind: 'favorites' })]).then(
      ([list, all, fav]) => {
        if (!alive) return;
        setRecent(list);
        setCounts({ all, fav });
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [app.services, app.dataVersion]);

  const progress = stats && stats.total > 0 ? (stats.completed + stats.failed) / stats.total : 0;

  return (
    <View style={{ flex: 1 }}>
      <HomeHero subtitle={app.syncing ? '写真を確認しています…' : '子どもの写真を、見返しやすく。'} />
      <ScrollView contentContainerStyle={styles.page} testID="home">
        <LimitedAccessNotice />

        <View style={styles.statRow}>
          <StatCard label="写真" value={counts?.all} unit="枚" onPress={() => nav.setTab('photos')} />
          <StatCard label="お気に入り" value={counts?.fav} unit="枚" onPress={() => nav.push({ name: 'favorites' })} />
          <StatCard label="チェック済み" value={stats ? Math.round(progress * 100) : undefined} unit="%" onPress={() => nav.setTab('organize')} />
        </View>

        <Card>
          <SectionTitle right={<Text style={styles.link} onPress={() => nav.setTab('photos')}>すべて見る</Text>}>最近の写真</SectionTitle>
          {counts && counts.all === 0 ? (
            <Text style={styles.muted}>まだ写真がありません。</Text>
          ) : (
            <View style={[styles.thumbRow, { gap: space.xs }]}>
              {recent.map((p) => (
                <PhotoThumb key={p.id} photo={p} size={thumb} onPress={() => nav.push({ name: 'photo', photoId: p.id })} />
              ))}
            </View>
          )}
        </Card>

        <Card>
          <SectionTitle>見直し候補</SectionTitle>
          <Text style={styles.muted}>
            {runner.status === 'running'
              ? `品質チェック中…（${stats?.completed ?? 0} / ${stats?.total ?? 0}枚）`
              : stats && stats.total > 0 && stats.completed + stats.failed >= stats.total
                ? 'すべての写真をチェックしました。判定は目安です。'
                : '写真の明るさとブレを、このスマホの中でチェックします。'}
          </Text>
          <View style={{ marginVertical: space.md }}>
            <ProgressBar value={progress} />
          </View>
          <View style={{ gap: space.sm }}>
            {ISSUE_LABELS.map((label) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                onPress={() => nav.push({ name: 'filtered', filter: { kind: 'quality', label }, title: QUALITY_LABEL_TEXT[label] })}
                style={({ pressed }) => [styles.issue, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.issueIcon} accessible={false}>
                  {ISSUE_ICONS[label]}
                </Text>
                <Text style={styles.issueText}>{QUALITY_LABEL_TEXT[label]}</Text>
                <Text style={styles.issueCount}>{stats?.byLabel[label] ?? '–'}枚 ›</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h >= 4 && h < 10) return 'おはようございます';
  if (h >= 10 && h < 17) return 'こんにちは';
  return 'こんばんは';
}

/** ホームの上の飾り（あいさつ・マスコット・水玉・波） */
function HomeHero({ subtitle }: { subtitle: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: colors.surfaceAlt }}>
      <Dots />
      <View style={[styles.hero, { paddingTop: insets.top + space.md }]}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Text style={styles.heroHello}>{greeting()}</Text>
            <Sparkle size={12} />
          </View>
          <Text style={styles.heroTitle} accessibilityRole="header">
            ぱしゃりん
          </Text>
          <Text style={styles.heroSub}>{subtitle}</Text>
        </View>
        <Mascot size={92} />
      </View>
      <SoftWave />
    </View>
  );
}

function StatCard({ label, value, unit, onPress }: { label: string; value: number | undefined; unit: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} ${value ?? ''}${unit}`} style={({ pressed }) => [styles.stat, pressed && { opacity: 0.7 }]}>
      <Text style={styles.statValue}>
        {value ?? '–'}
        <Text style={styles.statUnit}>{unit}</Text>
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

const UNITS: { unit: GroupUnit; label: string }[] = [
  { unit: 'day', label: '日' },
  { unit: 'month', label: '月' },
  { unit: 'year', label: '年' },
];

export function PhotosScreen() {
  const app = useApp();
  const nav = useNav();
  const [unit, setUnit] = useState<GroupUnit>('day');
  const selection = usePhotoSelection();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader
        title="写真"
        right={
          <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}>
            <SelectToggle selection={selection} />
            <Pressable
              testID="open-search"
              accessibilityRole="button"
              accessibilityLabel="検索"
              onPress={() => nav.push({ name: 'search' })}
              style={styles.searchButton}
              hitSlop={6}
            >
              <Icon name="search" size={20} color={colors.text} />
            </Pressable>
            {UNITS.map((u) => (
              <Chip key={u.unit} label={u.label} selected={unit === u.unit} onPress={() => setUnit(u.unit)} />
            ))}
          </View>
        }
      />
      <PhotoGrid
        testID="photo-grid"
        filter={{ kind: 'all' }}
        unit={unit}
        selection={selection}
        header={
          <View style={{ paddingTop: space.sm }}>
            <LimitedAccessNotice />
          </View>
        }
        empty={
          <EmptyState
            title="写真がありません"
            message={app.permission === 'limited' ? '見せる写真を追加すると、ここに表示されます。' : 'カメラで写真を撮ると、ここに表示されます。'}
          />
        }
      />
      <SelectionBar selection={selection} />
    </View>
  );
}

export function FilteredPhotosScreen({ filter, title }: { filter: PhotoFilter; title: string }) {
  const nav = useNav();
  const selection = usePhotoSelection();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title={title} subtitle="判定は目安です。写真は削除されません" onBack={() => nav.back()} right={<SelectToggle selection={selection} />} />
      <PhotoGrid testID="filtered-grid" filter={filter} unit="month" selection={selection} empty={<EmptyState title="当てはまる写真はありません" />} />
      <SelectionBar selection={selection} />
    </View>
  );
}

export function OrganizeScreen() {
  const app = useApp();
  const nav = useNav();
  const stats = useAnalysisStats();
  const runner = useRunnerState();
  const done = stats ? stats.completed + stats.failed : 0;
  const finished = !!stats && stats.total > 0 && done >= stats.total;
  const runner_ = app.services?.runner;
  const groupCount = useGroupCount();

  const statusText =
    runner.status === 'running'
      ? 'チェックしています…（画面の操作を優先して、少しずつ進めます）'
      : runner.status === 'paused'
        ? (runner.pauseReason ?? '一時停止中')
        : finished
          ? 'すべての写真をチェックしました'
          : stats?.total === 0
            ? 'チェックする写真がありません'
            : 'まだチェックしていない写真があります';

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="整理" subtitle="ブレ・ピンぼけ・暗さ・明るさのチェック" />
      <ScrollView contentContainerStyle={styles.page} testID="organize">
        <Card>
          <SectionTitle>品質チェック</SectionTitle>
          <Text style={styles.big} testID="analysis-count">
            {stats ? `${done} / ${stats.total}` : '–'}
            <Text style={styles.statUnit}> 枚</Text>
          </Text>
          <View style={{ marginVertical: space.md }}>
            <ProgressBar value={stats && stats.total ? done / stats.total : 0} />
          </View>
          <Text style={styles.muted} accessibilityLiveRegion="polite" testID="analysis-status">
            {statusText}
          </Text>
          <View style={{ marginTop: space.lg }}>
            {runner.status === 'running' ? (
              <Button label="一時停止" kind="secondary" onPress={() => void runner_?.pause()} testID="analysis-pause" />
            ) : (
              <Button
                label={finished ? 'チェック済み' : runner.status === 'paused' ? '再開する' : 'チェックする'}
                onPress={() => void runner_?.start()}
                disabled={finished || stats?.total === 0}
                testID="analysis-start"
              />
            )}
          </View>
          {stats && stats.failed > 0 ? (
            <View style={{ marginTop: space.md }}>
              <Notice
                tone="warning"
                action={
                  <Button
                    label="もう一度チェックする"
                    kind="secondary"
                    onPress={async () => {
                      await app.services?.db.clearFailedAnalyses();
                      void runner_?.start();
                    }}
                  />
                }
              >
                {stats.failed}枚の写真をチェックできませんでした（写真が読めない・対応していない形式など）。
              </Notice>
            </View>
          ) : null}
        </Card>

        <Card>
          <SectionTitle>似ている写真・ベストショット</SectionTitle>
          <Text style={[styles.muted, { marginBottom: space.md }]}>
            連写や続けて撮った似ている写真をまとめ、いちばん見返しやすい1枚（👑 おすすめ）を選びます。
          </Text>
          <Pressable
            testID="open-groups"
            accessibilityRole="button"
            onPress={() => nav.push({ name: 'groups' })}
            style={({ pressed }) => [styles.issue, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.issueIcon} accessible={false}>
              🧩
            </Text>
            <Text style={styles.issueText}>似ている写真</Text>
            <Text style={styles.issueCount} testID="group-count">
              {groupCount ?? '–'}組 ›
            </Text>
          </Pressable>
        </Card>

        <Card>
          <SectionTitle>見直し候補</SectionTitle>
          <Text style={[styles.muted, { marginBottom: space.md }]}>
            候補を表示するだけで、写真を消したり変えたりはしません。夜景やわざとぼかした写真が入ることもあります。
          </Text>
          <View style={{ gap: space.sm }}>
            {(['maybe_blurry', 'too_dark', 'too_bright', 'ok'] as QualityLabel[]).map((label) => (
              <Pressable
                key={label}
                testID={`label-${label}`}
                accessibilityRole="button"
                onPress={() => nav.push({ name: 'filtered', filter: { kind: 'quality', label }, title: QUALITY_LABEL_TEXT[label] })}
                style={({ pressed }) => [styles.issue, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.issueIcon} accessible={false}>
                  {ISSUE_ICONS[label]}
                </Text>
                <Text style={styles.issueText}>{QUALITY_LABEL_TEXT[label]}</Text>
                <Text style={styles.issueCount}>{stats?.byLabel[label] ?? '–'}枚 ›</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

export const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: space.xxl },
  statRow: { flexDirection: 'row', gap: space.sm },
  stat: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 3,
    borderBottomColor: colors.primarySoft,
  },
  statValue: { fontSize: font.xxl, fontWeight: '900', color: colors.primaryDark },
  statUnit: { fontSize: font.sm, fontWeight: '700', color: colors.textSub },
  statLabel: { fontSize: font.xs, color: colors.textSub, marginTop: 2 },
  link: { fontSize: font.sm, color: colors.primaryDark, fontWeight: '700', padding: space.xs },
  muted: { fontSize: font.sm, color: colors.textSub, lineHeight: 20 },
  thumbRow: { flexDirection: 'row', flexWrap: 'wrap' },
  issue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    minHeight: 48,
  },
  issueIcon: {
    fontSize: 17,
    width: 34,
    height: 34,
    lineHeight: 34,
    textAlign: 'center',
    borderRadius: 17,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  hero: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xl, gap: space.md, maxWidth: 720, width: '100%', alignSelf: 'center' },
  heroHello: { fontSize: font.sm, color: colors.textSub, fontWeight: '700' },
  heroTitle: { fontSize: 30, fontWeight: '900', color: colors.primaryDark, letterSpacing: 2, marginTop: 2 },
  heroSub: { fontSize: font.xs, color: colors.textSub, marginTop: 2 },
  issueText: { flex: 1, fontSize: font.md, fontWeight: '700', color: colors.text },
  issueCount: { fontSize: font.sm, color: colors.textSub, fontWeight: '700' },
  big: { fontSize: 34, fontWeight: '900', color: colors.text },
  searchButton: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
});
