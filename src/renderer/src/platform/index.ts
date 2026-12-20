import { Capacitor } from '@capacitor/core'
import type { Platform } from './types'
import { electronPlatform } from './electron'
import { capacitorPlatform } from './capacitor'
import { webPlatform } from './web'

export const platform: Platform = window.happy
  ? electronPlatform
  : Capacitor.isNativePlatform()
    ? capacitorPlatform
    : webPlatform

export const isMobile = platform.runtime === 'android'
export type { Platform, PlatformCapabilities, Runtime } from './types'
