/** 設定（写真へのアクセス・チェックの設定・プライバシー・データ削除） */
import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { PhotoPermissionState } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Button, Card, Notice } from '../components/basics';
import { ConfirmDialog, ScreenHeader } from '../components/frame';
import { colors, font, space } from '../theme';

const PERMISSION_TEXT: Record<PhotoPermissionState, string> = {
  granted: 'すべての写真を許可',
  limited: '一部の写真だけ許可',
  denied: '許可されていません',
  undetermined: 'まだ選んでいません',
  unavailable: 'この環境では使えません',
};

export function SettingsScreen() {
  const app = useApp();
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="設定" />
      <ScrollView contentContainerStyle={styles.page} testID="settings">
        <Card>
          <Text style={styles.cardTitle}>写真へのアクセス</Text>
          {app.isWeb ? (
            <>
              <Text style={styles.body}>ブラウザ版は、選んだ写真とお試し写真だけを扱います。</Text>
              <Row label="お試し写真を表示">
                <Switch
                  value={app.demoEnabled}
                  onValueChange={(v) => void app.setDemoEnabled(v)}
                  trackColor={{ true: colors.primary }}
                  accessibilityLabel="お試し写真を表示"
                  testID="demo-switch"
                />
              </Row>
              <Button label="写真を追加する" kind="secondary" onPress={() => void app.changeSelection()} />
            </>
          ) : (
            <>
              <Row label="今の状態">
                <Text style={styles.value}>{PERMISSION_TEXT[app.permission]}</Text>
              </Row>
              <View style={{ gap: space.sm, marginTop: space.sm }}>
                {app.canChangeSelection ? <Button label="見せる写真を追加・変更" kind="secondary" onPress={() => void app.changeSelection()} /> : null}
                <Button label="設定アプリで変更する" kind="secondary" onPress={app.openOsSettings} />
              </View>
            </>
          )}
        </Card>

        <Card>
          <Text style={styles.cardTitle}>品質チェック</Text>
          <Row label="写真が増えたら自動でチェック">
            <Switch
              value={app.autoAnalysis}
              onValueChange={(v) => void app.setAutoAnalysis(v)}
              trackColor={{ true: colors.primary }}
              accessibilityLabel="写真が増えたら自動でチェック"
            />
          </Row>
          <Text style={styles.note}>チェックはこのスマホの中だけで行います。バッテリー残量が少ないときや省電力モードのときは一時停止します。</Text>
        </Card>

        <Card>
          <Text style={styles.cardTitle}>プライバシー</Text>
          {[
            '写真をアプリの中にコピーしません。スマホの写真をそのまま参照します。',
            '写真をインターネットに送信しません（クラウドでの解析は使っていません）。',
            'アプリが写真を削除・変更することはありません。',
            'アプリが保存するのは、写真の参照情報・お気に入り・チェック結果・アルバム・子どもの名前と誕生日・設定だけです。',
            '広告はまだ表示していません。',
          ].map((t) => (
            <Text key={t} style={styles.bullet}>
              ・{t}
            </Text>
          ))}
        </Card>

        <Card>
          <Text style={styles.cardTitle}>データ</Text>
          <Text style={styles.body}>お気に入り・チェック結果・アルバム・子どもの登録・設定など、アプリの中のデータを削除します。スマホの写真は消えません。</Text>
          <Button label="アプリ内のデータを削除" kind="danger" onPress={() => setConfirm(true)} style={{ marginTop: space.md }} testID="reset-data" />
          {done ? (
            <View style={{ marginTop: space.md }}>
              <Notice>{done}</Notice>
            </View>
          ) : null}
        </Card>

        <Card>
          <Text style={styles.cardTitle}>はじめの画面</Text>
          <Text style={styles.body}>
            {app.isWeb
              ? 'アプリの説明と、「お試し写真で試す／写真を選ぶ」の画面に戻ります。お気に入りやアルバムは消えません。'
              : 'アプリの説明の画面に戻ります。お気に入りやアルバムは消えません。'}
          </Text>
          <Button label="最初の案内画面に戻る" kind="secondary" onPress={app.showOnboarding} style={{ marginTop: space.md }} testID="show-onboarding" />
        </Card>

        <Text style={styles.version}>ぱしゃりん バージョン {Constants.expoConfig?.version ?? '-'}</Text>
      </ScrollView>

      <ConfirmDialog
        visible={confirm}
        title="アプリ内のデータを削除しますか？"
        message="お気に入り・チェック結果・アルバム・子どもの登録がすべて消えます。元に戻せません。スマホの写真は削除されません。"
        confirmLabel="削除する"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void app.resetAppData().then(() => setDone('アプリ内のデータを削除しました。写真の一覧は作り直しています。'));
        }}
      />
    </View>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: space.xxl },
  cardTitle: { fontSize: font.lg, fontWeight: '800', color: colors.text, marginBottom: space.sm },
  body: { fontSize: font.sm, color: colors.textSub, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: space.md },
  label: { fontSize: font.md, color: colors.text, flex: 1 },
  value: { fontSize: font.md, color: colors.text, fontWeight: '700' },
  note: { fontSize: font.xs, color: colors.textSub, lineHeight: 18, marginTop: space.xs },
  bullet: { fontSize: font.sm, color: colors.text, lineHeight: 22 },
  version: { textAlign: 'center', fontSize: font.xs, color: colors.textSub },
});
