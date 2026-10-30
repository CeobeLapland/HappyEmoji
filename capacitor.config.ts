import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.happyemoji.app',
  appName: 'HappyEmoji',
  webDir: 'out/renderer',
  android: {
    allowMixedContent: false
  }
}

export default config
