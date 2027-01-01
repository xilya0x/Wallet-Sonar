#!/usr/bin/env bash
# Builds out/WalletSonar-<version>-android.apk from wallet-sonar.html. Needs Node 22, JDK 21 and the Android SDK.
# ANDROID_KEYSTORE_BASE64 + ANDROID_KEYSTORE_PASSWORD (alias "wallet-sonar") sign a release build,
# so updates install over the old version. Without them a debug-signed APK is built.
set -euo pipefail
V="$1"; V="${V#v}"
cd "$(dirname "$0")"
mkdir -p www assets ../out
cp ../wallet-sonar.html www/index.html
cp ../desktop/icon.png assets/logo.png
npm install --no-audit --no-fund
npx cap add android
npx capacitor-assets generate --android --iconBackgroundColor '#070B10' --iconBackgroundColorDark '#070B10' --splashBackgroundColor '#070B10' --splashBackgroundColorDark '#070B10'
IFS=. read -r major minor patch <<< "${V%%-*}"
sed -i "s/versionCode 1$/versionCode $((major * 10000 + minor * 100 + patch))/; s/versionName \"1.0\"/versionName \"$V\"/" android/app/build.gradle
cd android
if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > release.jks
  ./gradlew --no-daemon assembleRelease \
    -Pandroid.injected.signing.store.file="$PWD/release.jks" \
    -Pandroid.injected.signing.store.password="$ANDROID_KEYSTORE_PASSWORD" \
    -Pandroid.injected.signing.key.alias=wallet-sonar \
    -Pandroid.injected.signing.key.password="$ANDROID_KEYSTORE_PASSWORD"
  cp app/build/outputs/apk/release/app-release.apk "../../out/WalletSonar-$V-android.apk"
else
  ./gradlew --no-daemon assembleDebug
  cp app/build/outputs/apk/debug/app-debug.apk "../../out/WalletSonar-$V-android.apk"
fi
