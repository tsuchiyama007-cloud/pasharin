/** 画面の枠（上の見出し・下のタブ・確認ダイアログ） */
import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNav, type TabName } from '../navigation';
import { MIN_TOUCH, colors, font, radius, space } from '../theme';
import { Button } from './basics';

export function ScreenHeader({ title, subtitle, right, onBack }: { title: string; subtitle?: string; right?: ReactNode; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="戻る" style={styles.back} hitSlop={8}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

const TABS: { name: TabName; label: string; icon: string }[] = [
  { name: 'home', label: 'ホーム', icon: '🏠' },
  { name: 'photos', label: '写真', icon: '🖼️' },
  { name: 'favorites', label: 'お気に入り', icon: '⭐' },
  { name: 'organize', label: '整理', icon: '✨' },
  { name: 'settings', label: '設定', icon: '⚙️' },
];

export function TabBar() {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, space.sm) }]} accessibilityRole="tablist">
      {TABS.map((t) => {
        const selected = nav.tab === t.name && nav.stack.length === 0;
        return (
          <Pressable
            key={t.name}
            testID={`tab-${t.name}`}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected }}
            onPress={() => nav.setTab(t.name)}
            style={styles.tab}
          >
            <Text style={[styles.tabIcon, !selected && { opacity: 0.55 }]} accessible={false}>
              {t.icon}
            </Text>
            <Text style={[styles.tabLabel, selected && { color: colors.primaryDark }]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ConfirmDialog(props: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { visible, title, message, confirmLabel, danger, onConfirm, onCancel } = props;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.dialogMessage}>{message}</Text>
          <View style={{ gap: space.sm, marginTop: space.lg }}>
            <Button label={confirmLabel} kind={danger ? 'danger' : 'primary'} onPress={onConfirm} testID="dialog-confirm" />
            <Button label="やめる" kind="ghost" onPress={onCancel} testID="dialog-cancel" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    backgroundColor: colors.background,
    gap: space.sm,
  },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -space.sm },
  backText: { fontSize: 34, lineHeight: 38, color: colors.text },
  title: { fontSize: font.xl, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: font.xs, color: colors.textSub, marginTop: 2 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space.xs,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: MIN_TOUCH + 6 },
  tabIcon: { fontSize: 20 },
  tabLabel: { fontSize: 11, fontWeight: '700', color: colors.textSub, marginTop: 2 },
  overlay: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  dialog: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.xl, width: '100%', maxWidth: 420 },
  dialogTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text },
  dialogMessage: { fontSize: font.sm, color: colors.textSub, marginTop: space.sm, lineHeight: 21 },
});
