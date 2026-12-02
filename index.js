/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import App from './App';
import { name as appName } from './app.json';

// Native Android/iOS builds (react-native run-android / run-ios) look for "TAC".
AppRegistry.registerComponent(appName, () => App);

// Expo (npx expo start / Expo Go) looks for "main".
registerRootComponent(App);
