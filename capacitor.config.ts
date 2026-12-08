import type {CapacitorConfig} from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tapaid.app',
  appName: 'TapAid',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  plugins: {
    BluetoothLe: {
      displayStrings: {
        scanning: 'Scanning for TapAid bracelet...',
        cancel: 'Cancel',
        availableDevices: 'Nearby TapAid Bracelets',
        noDeviceFound: 'No TapAid bracelet found nearby',
      },
    },
  },
};

export default config;
