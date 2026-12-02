---
name: android-apk-ci
description: Build the SOS Animal Android APK locally or in GitHub Actions and publish it to a GitHub Release.
---
Local (Windows): `JAVA_HOME` must be JDK 17 or 21 (Android Studio's `jbr`), not 25. `ANDROID_HOME` = `%LOCALAPPDATA%\Android\Sdk`.
A project path with spaces can break the native (CMake) build; copy the repo to a short path such as `C:\sos` if it does.

    cd apps/mobile
    npx expo-doctor
    npx expo prebuild --platform android --clean
    cd android && ./gradlew assembleRelease

Output: `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`.
`EXPO_PUBLIC_API_URL` is baked in at build time.

CI: `.github/workflows/release.yml` runs on tags `v*`. Signing secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them the APK is debug-signed (installable, not for distribution).
Never commit keystores or the generated `android/` folder.
