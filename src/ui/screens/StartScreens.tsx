/** 初回案内と、写真へのアクセス許可の画面 */
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '../../state/AppContext';
import { Button, Card, Notice } from '../components/basics';
import { Mascot, Sparkle } from '../components/Mascot';
import { colors, font, radius, space } from '../theme';

const PROMISES = [
  { icon: '📱', title: '写真はスマホの中のまま', text: '写真をアプリにコピーしません。スマホの写真をそのまま見て整理します。' },
  { icon: '🔒', title: '外に送りません', text: '整理のための解析は、このスマホの中だけで行います。写真をインターネットに送ることはありません。' },
  { icon: '🗑️', title: '勝手に消しません', text: 'ブレや暗い写真は「候補」として知らせるだけ。アプリが写真を削除することはありません。' },
];

function Logo() {
  return (
    <View style={styles.logoWrap}>
      <View style={styles.logo}>
        <Mascot size={132} />
        <View style={[styles.sparkle, { top: 6, right: 4 }]}>
          <Sparkle size={22} />
        </View>
        <View style={[styles.sparkle, { bottom: 18, left: 0 }]}>
          <Sparkle size={14} color={colors.primary} />
        </View>
      </View>
      <Text style={styles.appName}>ぱしゃりん</Text>
      <Text style={styles.tagline}>子どもの写真を、見返しやすく。</Text>
    </View>
  );
}

export function OnboardingScreen() {
  const { completeOnboarding } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}>
      <Logo />
      <Text style={styles.lead}>
        たくさん撮った写真を、日付ごとに見やすく並べて、ブレや暗い写真の候補も教えてくれるアプリです。
      </Text>
      <View style={{ gap: space.md, marginTop: space.xl }}>
        {PROMISES.map((p) => (
          <Card key={p.title} style={styles.promise}>
            <Text style={styles.promiseIcon} accessible={false}>
              {p.icon}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.promiseTitle}>{p.title}</Text>
              <Text style={styles.promiseText}>{p.text}</Text>
            </View>
          </Card>
        ))}
      </View>
      <Button label="はじめる" onPress={() => void completeOnboarding()} style={{ marginTop: space.xxl }} testID="onboarding-start" />
    </ScrollView>
  );
}

export function PermissionScreen() {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const run = (f: () => Promise<void>) => {
    setBusy(true);
    f().finally(() => setBusy(false));
  };

  if (app.isWeb) {
    return (
      <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl }]}>
        <Logo />
        <Card style={{ marginTop: space.xl }}>
          <Text style={styles.cardTitle}>ブラウザ版で試す</Text>
          <Text style={styles.body}>
            ブラウザからはスマホの写真ライブラリを直接読めないため、見たい写真を選んでください。選んだ写真はこのブラウザの中だけで使い、どこにも送りません。
          </Text>
          <View style={{ gap: space.sm, marginTop: space.lg }}>
            {app.permission === 'limited' ? (
              <Button label="今の写真のまま続ける" onPress={app.continueToMain} testID="web-continue" />
            ) : null}
            {/* ファイル選択はボタンを押したその場で開く必要があるため、busy 表示はしない */}
            <Button label="写真を選ぶ" onPress={() => void app.requestPermission()} testID="web-pick" />
            <Button label="お試し写真で試す" kind="secondary" onPress={() => run(() => app.setDemoEnabled(true))} loading={busy} testID="web-demo" />
          </View>
        </Card>
        <Notice>選んだ写真は、ページを閉じると見られなくなります（お気に入りと解析結果は残り、同じ写真を選び直すと戻ります）。</Notice>
      </ScrollView>
    );
  }

  const denied = app.permission === 'denied';
  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.xl }]}>
      <Logo />
      <Card style={{ marginTop: space.xl }}>
        <Text style={styles.cardTitle}>写真へのアクセスを許可してください</Text>
        <Text style={styles.body}>
          ぱしゃりんは、スマホの写真を日付ごとに並べたり、ブレや暗さをチェックしたりするために写真を読み取ります。写真の変更・削除・送信はしません。
        </Text>
        <Text style={[styles.body, { marginTop: space.sm }]}>「一部の写真だけ許可」を選ぶこともできます。その場合は、選んだ写真だけを整理します。</Text>
        {denied ? (
          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <Notice tone="warning">写真へのアクセスが許可されていません。設定アプリで「ぱしゃりん」の写真へのアクセスを許可してください。</Notice>
            <Button label="設定アプリを開く" onPress={app.openOsSettings} testID="open-settings" />
            <Button label="もう一度確認する" kind="ghost" onPress={() => run(app.requestPermission)} loading={busy} />
          </View>
        ) : (
          <Button label="写真へのアクセスを許可" onPress={() => run(app.requestPermission)} loading={busy} style={{ marginTop: space.lg }} testID="grant" />
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.xl, maxWidth: 560, width: '100%', alignSelf: 'center', gap: space.md },
  logoWrap: { alignItems: 'center' },
  logo: {
    width: 168,
    height: 168,
    borderRadius: 84,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkle: { position: 'absolute' },
  appName: { fontSize: 32, fontWeight: '900', color: colors.primaryDark, marginTop: space.md, letterSpacing: 2 },
  tagline: { fontSize: font.md, color: colors.textSub, marginTop: space.xs },
  lead: { fontSize: font.md, color: colors.text, lineHeight: 24, textAlign: 'center', marginTop: space.lg },
  promise: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', borderRadius: radius.md },
  promiseIcon: {
    fontSize: 22,
    width: 44,
    height: 44,
    lineHeight: 44,
    textAlign: 'center',
    borderRadius: 22,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  promiseTitle: { fontSize: font.md, fontWeight: '800', color: colors.text },
  promiseText: { fontSize: font.sm, color: colors.textSub, lineHeight: 20, marginTop: 2 },
  cardTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text, marginBottom: space.sm },
  body: { fontSize: font.sm, color: colors.textSub, lineHeight: 21 },
});
