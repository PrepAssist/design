/**
 * @format
 */

import 'react-native-gesture-handler';
import { AppRegistry, LogBox } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { registerBackgroundNotificationHandlers } from './src/services/pushNotifications';

LogBox.ignoreAllLogs(true);
registerBackgroundNotificationHandlers();

AppRegistry.registerComponent(appName, () => App);
