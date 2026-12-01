/** 入力用のダイアログ（アルバム名・子どもの登録・アルバムへの追加） */
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { formatBirthday, parseBirthday } from '../../domain/age';
import type { AlbumSummary, Child } from '../../domain/types';
import { MIN_TOUCH, colors, font, radius, space } from '../theme';
import { Button } from './basics';

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  error?: string | null;
  testID?: string;
  keyboardType?: 'default' | 'numbers-and-punctuation';
  maxLength?: number;
}) {
  return (
    <View style={{ marginTop: space.md }}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        testID={props.testID}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={colors.textSub}
        accessibilityLabel={props.label}
        keyboardType={props.keyboardType}
        maxLength={props.maxLength ?? 40}
        style={[styles.input, props.error ? { borderColor: colors.danger } : null]}
      />
      {props.error ? <Text style={styles.error}>{props.error}</Text> : null}
    </View>
  );
}

/** 名前を1つ入力する（アルバムの作成・名前の変更） */
export function TextPromptSheet(props: {
  visible: boolean;
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(props.initial ?? '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (props.visible) {
      setValue(props.initial ?? '');
      setError(null);
    }
  }, [props.visible, props.initial]);
  const submit = () => {
    const v = value.trim();
    if (!v) return setError('名前を入れてください');
    props.onSubmit(v);
  };
  return (
    <Sheet visible={props.visible} title={props.title} onClose={props.onClose}>
      <Field label={props.label} value={value} onChangeText={(v) => (setValue(v), setError(null))} error={error} testID="prompt-input" placeholder="例：はじめての公園" />
      <View style={styles.actions}>
        <Button label={props.confirmLabel} onPress={submit} testID="prompt-ok" />
        <Button label="やめる" kind="ghost" onPress={props.onClose} />
      </View>
    </Sheet>
  );
}

/** 子どもの登録・編集（表示名と、任意で誕生日） */
export function ChildSheet(props: {
  visible: boolean;
  child: Child | null;
  onSave: (value: { displayName: string; birthday: string | null }) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [errors, setErrors] = useState<{ name?: string; birthday?: string }>({});
  useEffect(() => {
    if (props.visible) {
      setName(props.child?.displayName ?? '');
      setBirthday(props.child?.birthday ?? '');
      setErrors({});
    }
  }, [props.visible, props.child]);

  const parsed = birthday.trim() ? parseBirthday(birthday) : null;
  const submit = () => {
    const e: typeof errors = {};
    if (!name.trim()) e.name = '名前（ニックネームで構いません）を入れてください';
    if (birthday.trim() && !parsed) e.birthday = '「2024-05-05」の形で入れてください';
    if (parsed && parsed > todayString()) e.birthday = '未来の日付は登録できません';
    setErrors(e);
    if (Object.keys(e).length) return;
    props.onSave({ displayName: name.trim(), birthday: parsed });
  };

  return (
    <Sheet visible={props.visible} title={props.child ? '子どもの情報を変更' : '子どもを登録'} onClose={props.onClose}>
      <Text style={styles.note}>名前はニックネームで構いません。誕生日を入れると、写真ごとに「何歳何か月」を表示します（このスマホの中だけに保存）。</Text>
      <Field
        label="名前"
        value={name}
        onChangeText={(v) => (setName(v), setErrors((e) => ({ ...e, name: undefined })))}
        error={errors.name}
        testID="child-name"
        placeholder="例：はな"
        maxLength={20}
      />
      <Field
        label="誕生日（任意）"
        value={birthday}
        onChangeText={(v) => (setBirthday(v), setErrors((e) => ({ ...e, birthday: undefined })))}
        error={errors.birthday}
        testID="child-birthday"
        placeholder="例：2024-05-05"
        keyboardType="numbers-and-punctuation"
        maxLength={12}
      />
      {parsed && !errors.birthday ? <Text style={styles.hint}>{formatBirthday(parsed)} として登録します</Text> : null}
      <View style={styles.actions}>
        <Button label={props.child ? '保存する' : '登録する'} onPress={submit} testID="child-save" />
        {props.onDelete ? <Button label="登録を削除" kind="danger" onPress={props.onDelete} testID="child-delete" /> : null}
        <Button label="やめる" kind="ghost" onPress={props.onClose} />
      </View>
    </Sheet>
  );
}

function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 写真を入れるアルバムを選ぶ（チェックを付け外しすると、すぐに反映） */
export function AlbumPickerSheet(props: {
  visible: boolean;
  albums: AlbumSummary[];
  selected: number[];
  onToggle: (albumId: number, on: boolean) => void;
  onCreate: (title: string) => void;
  onClose: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  useEffect(() => {
    if (props.visible) {
      setCreating(false);
      setTitle('');
    }
  }, [props.visible]);
  return (
    <Sheet visible={props.visible} title="アルバムに追加" onClose={props.onClose}>
      <ScrollView style={{ maxHeight: 320, marginTop: space.sm }}>
        {props.albums.length === 0 ? <Text style={styles.note}>まだアルバムがありません。新しく作ってください。</Text> : null}
        {props.albums.map((a) => {
          const on = props.selected.includes(a.id);
          return (
            <Pressable
              key={a.id}
              testID={`album-option-${a.id}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={a.title}
              onPress={() => props.onToggle(a.id, !on)}
              style={styles.option}
            >
              <View style={[styles.check, on && styles.checkOn]}>{on ? <Text style={styles.checkMark}>✓</Text> : null}</View>
              <Text style={styles.optionText} numberOfLines={1}>
                {a.title}
              </Text>
              <Text style={styles.optionCount}>{a.count}枚</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {creating ? (
        <View>
          <Field label="新しいアルバムの名前" value={title} onChangeText={setTitle} testID="new-album-title" placeholder="例：運動会" />
          <Button
            label="作って追加"
            onPress={() => {
              if (title.trim()) {
                props.onCreate(title.trim());
                setCreating(false);
                setTitle('');
              }
            }}
            disabled={!title.trim()}
            style={{ marginTop: space.sm }}
            testID="new-album-ok"
          />
        </View>
      ) : (
        <Button label="＋ 新しいアルバム" kind="secondary" onPress={() => setCreating(true)} style={{ marginTop: space.md }} testID="new-album" />
      )}
      <Button label="閉じる" kind="ghost" onPress={props.onClose} style={{ marginTop: space.sm }} testID="album-picker-close" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: space.lg },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.xl, width: '100%', maxWidth: 440 },
  title: { fontSize: font.lg, fontWeight: '800', color: colors.text },
  label: { fontSize: font.sm, fontWeight: '700', color: colors.text, marginBottom: space.xs },
  input: {
    minHeight: MIN_TOUCH + 4,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.background,
  },
  error: { color: colors.danger, fontSize: font.xs, marginTop: space.xs },
  hint: { color: colors.accent, fontSize: font.xs, marginTop: space.xs, fontWeight: '700' },
  note: { fontSize: font.sm, color: colors.textSub, lineHeight: 20, marginTop: space.sm },
  actions: { gap: space.sm, marginTop: space.lg },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH + 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  check: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: '#fff', fontWeight: '900', fontSize: 14 },
  optionText: { flex: 1, fontSize: font.md, color: colors.text },
  optionCount: { fontSize: font.xs, color: colors.textSub },
});
