import type { CapacitorConfig } from '@capacitor/cli'
import { page } from './shared/brand.ts'

const config: CapacitorConfig = {
  appId: 'com.riotertrov97.nextstop',
  appName: 'NextStop',
  // @cloudflare/vite-plugin writes the client build to dist/client and the Worker to dist/nextstop.
  webDir: 'dist/client',
  plugins: {
    SplashScreen: {
      backgroundColor: page.light,
      launchAutoHide: true,
      launchShowDuration: 0,
      showSpinner: false,
    },
  },
}

export default config
