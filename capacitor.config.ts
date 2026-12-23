// capacitor.config.ts
import { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  /*
   * Identidade nativa definitiva do DFL Finance.
   *
   * Deve permanecer estável depois da primeira publicação
   * Android porque passa a identificar o aplicativo nativo.
   */
  appId: 'com.dflfinance.app',
  appName: 'DFL Finance',
  webDir: 'out',
  // WebView transparente até a primeira pintura: aparece o fundo da janela (claro ou escuro do sistema).
  android: { backgroundColor: '#00000000' },
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'LIGHT',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_dfl_finance',
      iconColor: '#20C77A',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
}

export default config
