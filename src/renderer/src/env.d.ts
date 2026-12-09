import type { StudioApi } from '@shared/types'

/**
 * The preload bridge is the only thing the renderer can reach the main process
 * through; this declares it for the web project.
 */
declare global {
  interface Window {
    api: StudioApi
  }
}

export {}
