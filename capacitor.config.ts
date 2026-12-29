import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.demo.cbe.ussd.simulator',
  appName: 'CBE USSD Demo',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;

