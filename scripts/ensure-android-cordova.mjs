// `cap sync android` her çalıştığında capacitor.settings.gradle ve capacitor.build.gradle
// dosyalarını yeniden üretir ve Cordova eklenti modülünü (:capacitor-cordova-android-plugins)
// listeden çıkarır. OneSignal Cordova Java köprü sınıflarının APK'ya dahil edilmesi için
// bu bağlantıyı sync sonrası güvence altına alır (idempotent).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const settingsPath = resolve('android/capacitor.settings.gradle');
const buildPath = resolve('android/app/capacitor.build.gradle');

let settings = readFileSync(settingsPath, 'utf8');
const cordovaInclude = "include ':capacitor-cordova-android-plugins'";
const cordovaProject =
  "project(':capacitor-cordova-android-plugins').projectDir = new File('./capacitor-cordova-android-plugins/')";

if (!settings.includes(cordovaInclude)) {
  const block = `${cordovaInclude}\n${cordovaProject}\n\n`;
  if (settings.includes("include ':capacitor-app'")) {
    settings = settings.replace("include ':capacitor-app'", block + "include ':capacitor-app'");
  } else {
    settings = settings.trimEnd() + '\n\n' + block;
  }
  writeFileSync(settingsPath, settings, 'utf8');
  console.log('ensure-android-cordova: added :capacitor-cordova-android-plugins to capacitor.settings.gradle');
}

let build = readFileSync(buildPath, 'utf8');
let buildChanged = false;
const cordovaDep = "implementation project(':capacitor-cordova-android-plugins')";

if (!build.includes(cordovaDep)) {
  build = build.replace(/dependencies\s*\{/, (match) => `${match}\n    ${cordovaDep}`);
  buildChanged = true;
}

if (!build.includes("dirs '../capacitor-cordova-android-plugins/src/main/libs'")) {
  const cordovaApply = 'apply from: "../capacitor-cordova-android-plugins/cordova.variables.gradle"';
  const flatDir = [
    'repositories {',
    '    flatDir{',
    "        dirs '../capacitor-cordova-android-plugins/src/main/libs', 'libs'",
    '    }',
    '}',
    '',
    cordovaApply,
  ].join('\n');
  if (build.includes(cordovaApply)) {
    build = build.replace(cordovaApply, flatDir);
    buildChanged = true;
  }
}

if (buildChanged) {
  writeFileSync(buildPath, build, 'utf8');
  console.log('ensure-android-cordova: updated app/capacitor.build.gradle Cordova module linkage');
}

console.log('ensure-android-cordova: Cordova Android plugin module is linked.');
