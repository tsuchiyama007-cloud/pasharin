/**
 * 写真の複数選択（まとめてアルバムに追加・お気に入り・アルバムから外す）。
 * - 「選択」ボタン、または写真の長押しで選択モードになる
 * - 写真をタップすると選ぶ／外す。日付の見出しの「すべて選択」で、その日（月）の写真をまとめて選べる
 * - 下のバーで、選んだ写真をまとめて操作する
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { AlbumSummary } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { MIN_TOUCH, colors, font, radius, shadow, space } from '../theme';
import { Button } from './basics';
import { Field, Sheet } from './modals';

export interface PhotoSelection {
  active: boolean;
  selected: Set<number>;
  /** 選べない写真（すでにアルバムに入っている、など） */
  disabled: Set<number>;
  /** 選べない写真に出す文字 */
  disabledLabel?: string;
  /** 選択モードを終えられないとき（追加用の画面）は true */
  locked: boolean;
  toggle(id: number): void;
  setMany(ids: number[], on: boolean): void;
  start(id?: number): void;
  finish(): void;
  /** 操作の結果（「12枚を追加しました」など）。少しのあいだ表示する */
  message: string | null;
  showMessage(text: string): void;
}

export function usePhotoSelection(options: { alwaysOn?: boolean; disabled?: Set<number>; disabledLabel?: string } = {}): PhotoSelection {
  const [active, setActive] = useState(!!options.alwaysOn);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disabled = options.disabled ?? EMPTY;
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const toggle = useCallback(
    (id: number) => {
      if (disabled.has(id)) return;
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      });
    },
    [disabled],
  );
  const setMany = useCallback(
    (ids: number[], on: boolean) =>
      setSelected((s) => {
        const n = new Set(s);
        for (const id of ids) {
          if (disabled.has(id)) continue;
          if (on) n.add(id);
          else n.delete(id);
        }
        return n;
      }),
    [disabled],
  );
  const start = useCallback(
    (id?: number) => {
      setActive(true);
      setMessage(null);
      if (id != null && !disabled.has(id)) setSelected((s) => new Set(s).add(id));
    },
    [disabled],
  );
  const finish = useCallback(() => {
    setSelected(new Set());
    if (!options.alwaysOn) setActive(false);
  }, [options.alwaysOn]);
  const showMessage = useCallback((text: string) => {
    setMessage(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 3000);
  }, []);

  // Android の戻るボタン：選択中なら、まず選択をやめる
  useEffect(() => {
    if (!active || options.alwaysOn) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      finish();
      return true;
    });
    return () => sub.remove();
  }, [active, options.alwaysOn, finish]);

  return useMemo(
    () => ({ active, selected, disabled, disabledLabel: options.disabledLabel, locked: !!options.alwaysOn, toggle, setMany, start, finish, message, showMessage }),
    [active, selected, disabled, options.disabledLabel, options.alwaysOn, toggle, setMany, start, finish, message, showMessage],
  );
}
const EMPTY = new Set<number>();

/** 画面の上に置く「選択」「キャンセル」ボタン */
export function SelectToggle({ selection }: { selection: PhotoSelection }) {
  if (selection.locked) return null;
  return (
    <Pressable
      testID="select-toggle"
      accessibilityRole="button"
      accessibilityLabel={selection.active ? '選択をやめる' : '写真を選択'}
      onPress={() => (selection.active ? selection.finish() : selection.start())}
      style={[styles.toggle, selection.active && styles.toggleOn]}
      hitSlop={6}
    >
      <Text style={[styles.toggleText, selection.active && { color: '#fff' }]}>{selection.active ? 'キャンセル' : '選択'}</Text>
    </Pressable>
  );
}

/** 下に出る操作バー。albumId を渡すと「アルバムから外す」も出る */
export function SelectionBar({ selection, albumId }: { selection: PhotoSelection; albumId?: number }) {
  const app = useApp();
  const db = app.services?.db;
  const [picking, setPicking] = useState(false);
  const ids = [...selection.selected];
  const n = ids.length;

  if (!selection.active && !selection.message) return null;
  if (!selection.active) {
    return (
      <View style={[styles.bar, styles.messageBar]} accessibilityLiveRegion="polite">
        <Text style={styles.messageText} testID="selection-message">
          {selection.message}
        </Text>
      </View>
    );
  }

  const done = (text: string) => {
    selection.finish();
    selection.showMessage(text);
    app.notifyDataChanged();
  };

  return (
    <View style={styles.bar} testID="selection-bar">
      <Text style={styles.count} accessibilityLiveRegion="polite" testID="selection-count">
        {n ? `${n}枚を選択中` : '写真をタップして選んでください'}
      </Text>
      <View style={styles.actions}>
        <Button label="アルバムに追加" onPress={() => setPicking(true)} disabled={!n} style={styles.action} testID="bulk-album" />
        <Button
          label="⭐ お気に入り"
          kind="secondary"
          disabled={!n}
          style={styles.action}
          testID="bulk-favorite"
          onPress={async () => {
            await db?.setFavorites(ids, true);
            done(`${n}枚をお気に入りに入れました`);
          }}
        />
        {albumId != null ? (
          <Button
            label="アルバムから外す"
            kind="danger"
            disabled={!n}
            style={styles.action}
            testID="bulk-remove"
            onPress={async () => {
              const removed = (await db?.removePhotosFromAlbum(albumId, ids, Date.now())) ?? 0;
              done(`${removed}枚をアルバムから外しました（写真は消えていません）`);
            }}
          />
        ) : null}
      </View>
      <BulkAlbumSheet
        visible={picking}
        count={n}
        onClose={() => setPicking(false)}
        onPick={async (album) => {
          setPicking(false);
          const added = (await db?.addPhotosToAlbum(album.id, ids, Date.now())) ?? 0;
          done(added === n ? `${added}枚を「${album.title}」に追加しました` : `${added}枚を「${album.title}」に追加しました（${n - added}枚は入っていました）`);
        }}
        onCreate={async (title) => {
          setPicking(false);
          if (!db) return;
          const id = await db.createAlbum(title, Date.now());
          const added = await db.addPhotosToAlbum(id, ids, Date.now());
          done(`アルバム「${title}」を作って、${added}枚を追加しました`);
        }}
      />
    </View>
  );
}

/** 追加先のアルバムを1つ選ぶ（または新しく作る） */
export function BulkAlbumSheet(props: {
  visible: boolean;
  count: number;
  onPick: (album: AlbumSummary) => void;
  onCreate: (title: string) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [title, setTitle] = useState('');
  useEffect(() => {
    if (!props.visible) return;
    setTitle('');
    app.services?.db.listAlbums().then(setAlbums, () => {});
  }, [props.visible, app.services]);
  return (
    <Sheet visible={props.visible} title={`${props.count}枚をアルバムに追加`} onClose={props.onClose}>
      <ScrollView style={{ maxHeight: 300, marginTop: space.sm }}>
        {albums.length === 0 ? <Text style={styles.note}>まだアルバムがありません。下で名前を入れて作ってください。</Text> : null}
        {albums.map((a) => (
          <Pressable
            key={a.id}
            testID={`bulk-album-${a.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${a.title}に追加`}
            onPress={() => props.onPick(a)}
            style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.optionText} numberOfLines={1}>
              📒 {a.title}
            </Text>
            <Text style={styles.optionCount}>{a.count}枚 ›</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Field label="新しいアルバムを作って追加" value={title} onChangeText={setTitle} placeholder="例：運動会" testID="bulk-new-title" />
      <Button label="作って追加" onPress={() => title.trim() && props.onCreate(title.trim())} disabled={!title.trim()} style={{ marginTop: space.sm }} testID="bulk-new-ok" />
      <Button label="やめる" kind="ghost" onPress={props.onClose} style={{ marginTop: space.sm }} />
    </Sheet>
  );
}

/** 追加専用の画面（アルバムに写真を追加）の下のバー */
export function AddToAlbumBar({ selection, onAdd }: { selection: PhotoSelection; onAdd: (ids: number[]) => void }) {
  const n = selection.selected.size;
  return (
    <View style={styles.bar} testID="add-bar">
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {n ? `${n}枚を選択中` : '追加したい写真をタップしてください'}
      </Text>
      <Button label={n ? `${n}枚を追加する` : '追加する'} onPress={() => onAdd([...selection.selected])} disabled={!n} testID="add-confirm" />
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: {
    minHeight: 36,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  toggleOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  toggleText: { fontSize: font.sm, fontWeight: '800', color: colors.primaryDark },
  bar: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.md,
    gap: space.sm,
    ...shadow,
    shadowOffset: { width: 0, height: -3 },
    elevation: 10,
  },
  messageBar: { backgroundColor: colors.accentSoft },
  messageText: { fontSize: font.sm, fontWeight: '700', color: colors.text, textAlign: 'center' },
  count: { fontSize: font.sm, fontWeight: '800', color: colors.text, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexGrow: 1, flexBasis: 120, minHeight: 44, paddingHorizontal: space.md },
  note: { fontSize: font.sm, color: colors.textSub, lineHeight: 20 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  optionText: { flex: 1, fontSize: font.md, color: colors.text, fontWeight: '700' },
  optionCount: { fontSize: font.xs, color: colors.textSub },
});
