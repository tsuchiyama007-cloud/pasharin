/** アプリの入口。起動状態に応じて、初回案内・許可・メイン画面を切り替える */
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppProvider, useApp } from './state/AppContext';
import { Button, EmptyState, Loading } from './ui/components/basics';
import { TabBar } from './ui/components/frame';
import { NavigationProvider, useNav } from './ui/navigation';
import { AlbumAddScreen, AlbumDetailScreen, AlbumsScreen, ChildDetailScreen, FavoritesScreen } from './ui/screens/AlbumScreens';
import { FilteredPhotosScreen, HomeScreen, OrganizeScreen, PhotosScreen } from './ui/screens/MainScreens';
import { PhotoDetailScreen } from './ui/screens/PhotoDetailScreen';
import { SearchScreen } from './ui/screens/SearchScreen';
import { GroupDetailScreen, SimilarGroupsScreen } from './ui/screens/SimilarScreens';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { OnboardingScreen, PermissionScreen } from './ui/screens/StartScreens';
import { colors } from './ui/theme';

function Main() {
  const nav = useNav();
  const top = nav.stack[nav.stack.length - 1];
  if (top?.name === 'photo') return <PhotoDetailScreen photoId={top.photoId} />;
  if (top?.name === 'filtered') return <FilteredPhotosScreen filter={top.filter} title={top.title} />;
  if (top?.name === 'favorites') return <FavoritesScreen />;
  if (top?.name === 'album') return <AlbumDetailScreen albumId={top.albumId} />;
  if (top?.name === 'albumAdd') return <AlbumAddScreen albumId={top.albumId} />;
  if (top?.name === 'child') return <ChildDetailScreen childId={top.childId} />;
  if (top?.name === 'groups') return <SimilarGroupsScreen />;
  if (top?.name === 'group') return <GroupDetailScreen groupId={top.groupId} />;
  if (top?.name === 'search') return <SearchScreen />;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {nav.tab === 'home' && <HomeScreen />}
        {nav.tab === 'photos' && <PhotosScreen />}
        {nav.tab === 'albums' && <AlbumsScreen />}
        {nav.tab === 'organize' && <OrganizeScreen />}
        {nav.tab === 'settings' && <SettingsScreen />}
      </View>
      <TabBar />
    </View>
  );
}

function Root() {
  const app = useApp();
  switch (app.phase) {
    case 'loading':
      return <Loading message="準備しています…" />;
    case 'error':
      return (
        <EmptyState
          emoji="😢"
          title="起動できませんでした"
          message={`${app.error ?? ''}\nもう一度試しても直らない場合は、アプリを再起動してください。`}
          action={<Button label="もう一度試す" onPress={app.retry} />}
        />
      );
    case 'onboarding':
      return <OnboardingScreen />;
    case 'permission':
      return <PermissionScreen />;
    case 'main':
      return (
        <NavigationProvider>
          <Main />
        </NavigationProvider>
      );
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <View style={styles.app}>
          <Root />
        </View>
        <StatusBar style="dark" />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.background },
});
