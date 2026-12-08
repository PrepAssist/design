import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(
  'node_modules/@react-native-documents/picker/android/src/main/java/com/reactnativedocumentpicker/RNDocumentPickerModule.kt',
);

if (fs.existsSync(target)) {
  const src = fs.readFileSync(target, 'utf8');
  const buggy = 'val currentActivity = currentActivity';
  const fixed = 'val currentActivity = reactApplicationContext.currentActivity';
  if (src.includes(buggy)) {
    fs.writeFileSync(target, src.replace(buggy, fixed));
    console.log('[fix-android-rn88] Patched RNDocumentPickerModule.kt for RN 0.88 currentActivity');
  }
}
