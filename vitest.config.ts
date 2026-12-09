import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // Integration tests redirect USERPROFILE and drive real files; they run in
    // their own config so `npm test` stays a pure unit run.
    exclude: ['**/node_modules/**', '**/.git/**', 'src/**/*.integration.test.ts'],
    environment: 'node',
  },
})
