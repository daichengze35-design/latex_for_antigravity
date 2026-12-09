import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * Integration tests against the app's real data path: a transcript written the
 * way the CLI writes it, in a throwaway profile, followed by the real tail.
 *
 * Kept out of `npm test` because they touch the filesystem and the process
 * environment; nothing here calls the network or the CLI itself.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.integration.test.ts'],
    reporters: 'verbose',
    // Every file shares one process environment and one fake home at a time.
    fileParallelism: false,
    pool: 'forks',
  },
})
