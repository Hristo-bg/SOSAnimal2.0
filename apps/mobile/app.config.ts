import type { ExpoConfig } from 'expo/config';

// Android blocks plain http in release builds, so it is allowed only when the API URL itself is http (local testing).
const apiUrl = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';

const config: ExpoConfig = {
  name: 'SOS Animal',
  slug: 'sos-animal',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  // Web exists only for the browser phone simulator (pnpm mobile:sim).
  platforms: ['android', 'web'],
  web: { bundler: 'metro', output: 'single' },
  android: {
    package: 'bg.sosanimal.app',
    versionCode: 1,
    allowBackup: false,
    permissions: ['CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
    blockedPermissions: ['android.permission.RECORD_AUDIO']
  },
  plugins: [
    'expo-font',
    'expo-secure-store',
    ['expo-image-picker', { cameraPermission: 'SOS Animal използва камерата за снимка на животното. / The camera photographs the animal.', microphonePermission: false }],
    ['expo-location', { locationWhenInUsePermission: 'Местоположението отива заедно със сигнала. / Your location is sent with the signal.' }],
    ['expo-build-properties', { android: { usesCleartextTraffic: apiUrl.startsWith('http://') } }]
  ]
};

export default config;
