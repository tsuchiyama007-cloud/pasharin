import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';

import App from './src/App';
import { registerServiceWorker } from './src/web/registerServiceWorker';

// registerRootComponent は AppRegistry.registerComponent('main', () => App) を呼ぶ。
// スマホアプリ版でもブラウザ版でも、同じ入口から起動する。
registerRootComponent(App);

if (Platform.OS === 'web') registerServiceWorker();
