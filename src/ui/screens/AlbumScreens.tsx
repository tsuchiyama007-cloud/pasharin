/** アルバムのタブ（お気に入り・子どもごと・自分で作るアルバム）と、それぞれの写真一覧 */
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ageAt, formatAge, formatBirthday } from '../../domain/age';
import type { AlbumSummary, ChildSummary, PhotoRecord } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Button, Card, EmptyState, SectionTitle } from '../components/basics';
import { ConfirmDialog, ScreenHeader } from '../components/frame';
import { ChildSheet, TextPromptSheet } from '../components/modals';
import { PhotoGrid, PhotoThumb, useChildren } from '../components/PhotoGrid';
import { useNav } from '../navigation';
import { MIN_TOUCH, colors, font, radius, space } from '../theme';

function useAlbums(): AlbumSummary[] | null {
  const { services, dataVersion } = useApp();
  const [albums, setAlbums] = useState<AlbumSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    services?.db.listAlbums().then((a) => alive && setAlbums(a), () => {});
    return () => {
      alive = false;
    };
  }, [services, dataVersion]);
  return albums;
}

function useFavoriteSummary(): { count: number; cover: PhotoRecord | null } {
  const { services, dataVersion } = useApp();
  const [s, setS] = useState<{ count: number; cover: PhotoRecord | null }>({ count: 0, cover: null });
  useEffect(() => {
    let alive = true;
    const db = services?.db;
    if (!db) return;
    Promise.all([db.countPhotos({ kind: 'favorites' }), db.listPhotos({ filter: { kind: 'favorites' }, limit: 1, offset: 0 })]).then(
      ([count, [cover]]) => alive && setS({ count, cover: cover ?? null }),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [services, dataVersion]);
  return s;
}

/** 表紙・名前・枚数の行 */
function EntryRow(props: { title: string; sub?: string | null; count: number; cover: PhotoRecord | null; emoji: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={`${props.title} ${props.count}枚`}
      onPress={props.onPress}
      style={({ pressed }) => [styles.entry, pressed && { opacity: 0.7 }]}
    >
      {props.cover ? (
        <PhotoThumb photo={{ ...props.cover, isFavorite: false }} size={56} onPress={props.onPress} />
      ) : (
        <View style={styles.coverEmpty}>
          <Text style={{ fontSize: 24 }} accessible={false}>
            {props.emoji}
          </Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.entryTitle} numberOfLines={1}>
          {props.title}
        </Text>
        {props.sub ? <Text style={styles.entrySub}>{props.sub}</Text> : null}
      </View>
      <Text style={styles.entryCount}>{props.count}枚 ›</Text>
    </Pressable>
  );
}

export function AlbumsScreen() {
  const app = useApp();
  const nav = useNav();
  const albums = useAlbums();
  const children = useChildren();
  const fav = useFavoriteSummary();
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [addingChild, setAddingChild] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="アルバム" subtitle="お気に入り・子どもごと・自分で作るアルバム" />
      <ScrollView contentContainerStyle={styles.page} testID="albums">
        <Card>
          <EntryRow title="お気に入り" emoji="⭐" count={fav.count} cover={fav.cover} onPress={() => nav.push({ name: 'favorites' })} testID="entry-favorites" />
        </Card>

        <Card>
          <SectionTitle right={<Text style={styles.link} onPress={() => setAddingChild(true)} testID="add-child">＋ 登録</Text>}>子ども</SectionTitle>
          {children.length === 0 ? (
            <Text style={styles.muted}>子どもを登録すると、写真に「誰が写っているか」を付けて、子どもごとに見られます。誕生日を入れると月齢も表示します。</Text>
          ) : (
            children.map((c) => (
              <EntryRow
                key={c.id}
                testID={`entry-child-${c.id}`}
                title={c.displayName}
                sub={c.birthday ? `${formatBirthday(c.birthday)}生まれ・いま ${formatAge(ageAt(c.birthday, Date.now())) ?? '-'}` : '誕生日は未登録'}
                emoji="🧒"
                count={c.count}
                cover={c.cover}
                onPress={() => nav.push({ name: 'child', childId: c.id })}
              />
            ))
          )}
        </Card>

        <Card>
          <SectionTitle right={<Text style={styles.link} onPress={() => setCreatingAlbum(true)} testID="add-album">＋ 作成</Text>}>アルバム</SectionTitle>
          {albums && albums.length === 0 ? (
            <Text style={styles.muted}>「運動会」「はじめての公園」など、好きな名前でアルバムを作れます。写真を開いて「アルバムに追加」で入れられます（写真はコピーされません）。</Text>
          ) : (
            albums?.map((a) => (
              <EntryRow key={a.id} testID={`entry-album-${a.id}`} title={a.title} emoji="📒" count={a.count} cover={a.cover} onPress={() => nav.push({ name: 'album', albumId: a.id })} />
            ))
          )}
        </Card>
      </ScrollView>

      <TextPromptSheet
        visible={creatingAlbum}
        title="新しいアルバム"
        label="アルバムの名前"
        confirmLabel="作成する"
        onClose={() => setCreatingAlbum(false)}
        onSubmit={async (title) => {
          setCreatingAlbum(false);
          await app.services?.db.createAlbum(title, Date.now());
          app.notifyDataChanged();
        }}
      />
      <ChildSheet
        visible={addingChild}
        child={null}
        onClose={() => setAddingChild(false)}
        onSave={async (v) => {
          setAddingChild(false);
          await app.services?.db.saveChild(v, Date.now());
          app.notifyDataChanged();
        }}
      />
    </View>
  );
}

export function FavoritesScreen() {
  const nav = useNav();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="お気に入り" subtitle="写真を開いて ☆ を押すと追加できます" onBack={() => nav.back()} />
      <PhotoGrid
        testID="favorites-grid"
        filter={{ kind: 'favorites' }}
        unit="month"
        empty={<EmptyState emoji="⭐" title="お気に入りはまだありません" message="写真を開いて「お気に入りに追加」を押すと、ここに集まります。" />}
      />
    </View>
  );
}

export function AlbumDetailScreen({ albumId }: { albumId: number }) {
  const app = useApp();
  const nav = useNav();
  const albums = useAlbums();
  const album = albums?.find((a) => a.id === albumId);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (albums && !album) {
    return (
      <View style={{ flex: 1 }}>
        <ScreenHeader title="アルバム" onBack={() => nav.back()} />
        <EmptyState emoji="📒" title="アルバムが見つかりません" />
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title={album?.title ?? 'アルバム'} subtitle={album ? `${album.count}枚` : undefined} onBack={() => nav.back()} />
      <PhotoGrid
        testID="album-grid"
        filter={{ kind: 'album', albumId }}
        unit="month"
        header={
          <View style={styles.toolbar}>
            <Button label="名前を変更" kind="secondary" onPress={() => setRenaming(true)} style={styles.toolButton} testID="album-rename" />
            <Button label="アルバムを削除" kind="danger" onPress={() => setDeleting(true)} style={styles.toolButton} testID="album-delete" />
          </View>
        }
        empty={<EmptyState emoji="📒" title="まだ写真がありません" message="写真を開いて「アルバムに追加」を押すと、ここに入ります。" />}
      />
      <TextPromptSheet
        visible={renaming}
        title="アルバムの名前を変更"
        label="アルバムの名前"
        initial={album?.title}
        confirmLabel="変更する"
        onClose={() => setRenaming(false)}
        onSubmit={async (title) => {
          setRenaming(false);
          await app.services?.db.renameAlbum(albumId, title, Date.now());
          app.notifyDataChanged();
        }}
      />
      <ConfirmDialog
        visible={deleting}
        title="アルバムを削除しますか？"
        message="アルバムだけを削除します。中の写真はスマホに残ります。"
        confirmLabel="削除する"
        danger
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          setDeleting(false);
          await app.services?.db.deleteAlbum(albumId);
          app.notifyDataChanged();
          nav.back();
        }}
      />
    </View>
  );
}

export function ChildDetailScreen({ childId }: { childId: number }) {
  const app = useApp();
  const nav = useNav();
  const children = useChildren();
  const child: ChildSummary | undefined = children.find((c) => c.id === childId);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const sub = child?.birthday ? `${formatBirthday(child.birthday)}生まれ・${child.count}枚` : child ? `${child.count}枚` : undefined;

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title={child?.displayName ?? '子ども'} subtitle={sub} onBack={() => nav.back()} />
      <PhotoGrid
        testID="child-grid"
        filter={{ kind: 'child', childId }}
        unit="month"
        header={
          <View style={styles.toolbar}>
            <Button label="情報を変更" kind="secondary" onPress={() => setEditing(true)} style={styles.toolButton} testID="child-edit" />
          </View>
        }
        empty={<EmptyState emoji="🧒" title="まだ写真がありません" message="写真を開いて「写っている子ども」で名前を選ぶと、ここに集まります。" />}
      />
      <ChildSheet
        visible={editing}
        child={child ?? null}
        onClose={() => setEditing(false)}
        onSave={async (v) => {
          setEditing(false);
          await app.services?.db.saveChild({ ...v, id: childId }, Date.now());
          app.notifyDataChanged();
        }}
        onDelete={() => {
          setEditing(false);
          setDeleting(true);
        }}
      />
      <ConfirmDialog
        visible={deleting}
        title="登録を削除しますか？"
        message="子どもの登録と、写真への名前付けを削除します。写真はスマホに残ります。"
        confirmLabel="削除する"
        danger
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          setDeleting(false);
          await app.services?.db.deleteChild(childId);
          app.notifyDataChanged();
          nav.back();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: space.xxl },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH + 20, paddingVertical: space.xs },
  coverEmpty: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  entryTitle: { fontSize: font.md, fontWeight: '800', color: colors.text },
  entrySub: { fontSize: font.xs, color: colors.textSub, marginTop: 2 },
  entryCount: { fontSize: font.sm, color: colors.textSub, fontWeight: '700' },
  link: { fontSize: font.sm, color: colors.primaryDark, fontWeight: '800', padding: space.sm },
  muted: { fontSize: font.sm, color: colors.textSub, lineHeight: 20 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.sm },
  toolButton: { flexGrow: 1, minHeight: 40 },
});
