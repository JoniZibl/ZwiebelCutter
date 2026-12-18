#!/usr/bin/env bash
# Erzeugt das Android-Projekt (Capacitor) aus dem fertigen Web-Build in dist/.
# Voraussetzung: Node 24+, vorher `npm run build`.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d android ] || npx cap add android
# App-Symbol und Startbild aus android-assets/logo.png
npx -y @capacitor/assets@4.0.0 generate --android --assetPath android-assets \
  --iconBackgroundColor '#110d14' --iconBackgroundColorDark '#110d14' \
  --splashBackgroundColor '#110d14' --splashBackgroundColorDark '#110d14'
# Berechtigungen: Speichern in „Dokumente“ (nur alte Android-Versionen), Vibration bei langem Drücken
M=android/app/src/main/AndroidManifest.xml
grep -q WRITE_EXTERNAL_STORAGE "$M" || sed -i 's#</manifest>#    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n    <uses-permission android:name="android.permission.VIBRATE" />\n</manifest>#' "$M"
# Versionsnummer aus der Anzahl der Commits
VC=$(git rev-list --count HEAD 2>/dev/null || echo 1)
sed -i "s/versionCode [0-9]*/versionCode $VC/; s/versionName \"[^\"]*\"/versionName \"0.9.$VC\"/" android/app/build.gradle
npx cap sync android
