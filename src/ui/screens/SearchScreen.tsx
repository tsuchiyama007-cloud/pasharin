/** 検索：言葉（ファイル名・アルバム名・子どもの名前）・年月・子ども・アルバム・お気に入り・チェック結果で絞り込む */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { QUALITY_LABEL_TEXT } from '../../domain/quality';
import type { AlbumSummary, QualityLabel, SearchCriteria } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Button, Chip, EmptyState } from '../components/basics';
import { ScreenHeader } from '../components/frame';
import { PhotoGrid, useChildren } from '../components/PhotoGrid';
import { SelectToggle, SelectionBar, usePhotoSelection } from '../components/selection';
import { useNav } from '../navigation';
import { MIN_TOUCH, colors, font, radius, space } from '../theme';

const LABELS: QualityLabel[] = ['ok', 'maybe_blurry', 'too_dark', 'too_bright'];

/** 年（と月）から、検索する期間を作る */
export function periodOf(year: number | null, month: number | null): { from: number | null; to: number | null } {
  if (year == null) return { from: null, to: null };
  if (month == null) return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() };
  return { from: new Date(year, month - 1, 1).getTime(), to: new Date(year, month, 1).getTime() };
}

export function SearchScreen() {
  const app = useApp();
  const nav = useNav();
  const children = useChildren();
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [childId, setChildId] = useState<number | null>(null);
  const [albumId, setAlbumId] = useState<number | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [label, setLabel] = useState<QualityLabel | null>(null);
  const selection = usePhotoSelection();

  useEffect(() => {
    const db = app.services?.db;
    if (!db) return;
    db.listAlbums().then(setAlbums, () => {});
    db.listYears().then(setYears, () => {});
  }, [app.services, app.dataVersion]);

  // 入力のたびに検索し直さないよう、打ち終わってから少し待つ
  useEffect(() => {
    const t = setTimeout(() => setQuery(text), 350);
    return () => clearTimeout(t);
  }, [text]);

  const criteria = useMemo<SearchCriteria>(
    () => ({ text: query, ...periodOf(year, month), childId, albumId, favoritesOnly, label }),
    [query, year, month, childId, albumId, favoritesOnly, label],
  );
  const anyCondition = !!query.trim() || year != null || childId != null || albumId != null || favoritesOnly || label != null;
  const clear = () => {
    setText('');
    setQuery('');
    setYear(null);
    setMonth(null);
    setChildId(null);
    setAlbumId(null);
    setFavoritesOnly(false);
    setLabel(null);
  };

  const form = (
    <View style={styles.form}>
      <TextInput
        testID="search-text"
        value={text}
        onChangeText={setText}
        placeholder="ファイル名・アルバム名・子どもの名前"
        placeholderTextColor={colors.textSub}
        accessibilityLabel="検索する言葉"
        returnKeyType="search"
        onSubmitEditing={() => setQuery(text)}
        style={styles.input}
      />
      {years.length ? (
        <ChipRow title="撮った年">
          {years.map((y) => (
            <Chip key={y} label={`${y}年`} selected={year === y} onPress={() => (setYear(year === y ? null : y), setMonth(null))} />
          ))}
        </ChipRow>
      ) : null}
      {year != null ? (
        <ChipRow title="月">
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <Chip key={m} label={`${m}月`} selected={month === m} onPress={() => setMonth(month === m ? null : m)} />
          ))}
        </ChipRow>
      ) : null}
      {children.length ? (
        <ChipRow title="子ども">
          {children.map((c) => (
            <Chip key={c.id} label={c.displayName} selected={childId === c.id} onPress={() => setChildId(childId === c.id ? null : c.id)} />
          ))}
        </ChipRow>
      ) : null}
      {albums.length ? (
        <ChipRow title="アルバム">
          {albums.map((a) => (
            <Chip key={a.id} label={a.title} selected={albumId === a.id} onPress={() => setAlbumId(albumId === a.id ? null : a.id)} />
          ))}
        </ChipRow>
      ) : null}
      <ChipRow title="そのほか">
        <Chip label="⭐ お気に入り" selected={favoritesOnly} onPress={() => setFavoritesOnly(!favoritesOnly)} />
        {LABELS.map((l) => (
          <Chip key={l} label={QUALITY_LABEL_TEXT[l]} selected={label === l} onPress={() => setLabel(label === l ? null : l)} />
        ))}
      </ChipRow>
      {anyCondition ? <Button label="条件をクリア" kind="ghost" onPress={clear} testID="search-clear" /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="検索" onBack={() => nav.back()} right={<SelectToggle selection={selection} />} />
      <PhotoGrid
        testID="search-grid"
        filter={{ kind: 'search', criteria }}
        unit="month"
        header={form}
        selection={selection}
        empty={<EmptyState title="条件に合う写真はありません" message="条件を減らしてみてください。" />}
      />
      <SelectionBar selection={selection} />
    </View>
  );
}

function ChipRow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: space.md }}>
      <Text style={styles.rowTitle}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: 2 }}>
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { paddingTop: space.sm, paddingBottom: space.sm },
  input: {
    minHeight: MIN_TOUCH + 4,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  rowTitle: { fontSize: font.xs, fontWeight: '800', color: colors.textSub, marginBottom: space.xs },
});
