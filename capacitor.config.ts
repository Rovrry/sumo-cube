import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'io.github.rovrry.sumocube',
  appName: '素魔 SuMo',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    backgroundColor: '#121214',
    allowMixedContent: false
  },
  plugins: {
    App: {
      disableBackButtonHandler: true
    }
  }
}

export default config
