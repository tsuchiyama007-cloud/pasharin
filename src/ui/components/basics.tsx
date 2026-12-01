/** よく使う部品（ボタン・カード・見出し・進み具合・空の表示など） */
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { MIN_TOUCH, colors, font, radius, shadow, space } from '../theme';
import { Mascot } from './Mascot';

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button(props: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityHint?: string;
}) {
  const { label, onPress, kind = 'primary', disabled, loading, style, testID, accessibilityHint } = props;
  const k = buttonKinds[kind];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: k.bg, borderColor: k.border },
        pressed && { opacity: 0.75 },
        kind === 'primary' && !disabled && styles.primaryShadow,
        (disabled || loading) && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={k.fg} /> : <Text style={[styles.buttonText, { color: k.fg }]}>{label}</Text>}
    </Pressable>
  );
}

const buttonKinds: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: '#fff', border: colors.primary },
  secondary: { bg: colors.surface, fg: colors.primaryDark, border: colors.primarySoft },
  ghost: { bg: 'transparent', fg: colors.textSub, border: 'transparent' },
  danger: { bg: colors.surface, fg: colors.danger, border: colors.dangerSoft },
};

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <View style={styles.sectionLeft}>
        <View style={styles.sectionDot} />
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {children}
        </Text>
      </View>
      {right}
    </View>
  );
}

export function ProgressBar({ value, color = colors.accent }: { value: number; color?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warning' | 'danger'; children: ReactNode; action?: ReactNode }) {
  const t = { info: [colors.accentSoft, colors.accent], warning: [colors.warningSoft, colors.warning], danger: [colors.dangerSoft, colors.danger] }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: t[0], borderLeftColor: t[1] }]} accessibilityRole="summary">
      <Text style={styles.noticeText}>{children}</Text>
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </View>
  );
}

/** 空のときの表示。emoji を省くとマスコットを出す */
export function EmptyState({ emoji, title, message, action }: { emoji?: string; title: string; message?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      {emoji ? (
        <Text style={styles.emptyEmoji} accessible={false}>
          {emoji}
        </Text>
      ) : (
        <Mascot size={110} style={{ marginBottom: space.md }} />
      )}
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={styles.emptyMessage}>{message}</Text> : null}
      {action ? <View style={{ marginTop: space.lg, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

export function Loading({ message = '読み込み中…' }: { message?: string }) {
  return (
    <View style={styles.empty} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[styles.emptyMessage, { marginTop: space.md }]}>{message}</Text>
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}
    >
      <Text style={[styles.chipText, selected && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH + 4,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: font.md, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.border, ...shadow },
  primaryShadow: { shadowColor: colors.primaryDark, shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  sectionLeft: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  sectionDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.primarySoft },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  sectionTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text },
  progressTrack: { height: 10, borderRadius: radius.pill, backgroundColor: colors.placeholder, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radius.pill },
  notice: { borderRadius: radius.md, padding: space.md, borderLeftWidth: 4 },
  noticeText: { fontSize: font.sm, color: colors.text, lineHeight: 20 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  emptyEmoji: { fontSize: 44, marginBottom: space.md },
  emptyTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text, textAlign: 'center' },
  emptyMessage: { fontSize: font.sm, color: colors.textSub, textAlign: 'center', marginTop: space.sm, lineHeight: 20 },
  chip: {
    minHeight: 36,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipText: { fontSize: font.sm, fontWeight: '700', color: colors.textSub },
});
