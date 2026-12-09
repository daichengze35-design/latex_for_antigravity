/**
 * Chooses the directory a new session starts in.
 *
 * `process.cwd()` is the obvious answer and the wrong one: the portable build
 * unpacks itself into a fresh temp directory on every launch, so sessions
 * would open somewhere different each time — and Antigravity scopes its
 * conversation history to the working directory, so each run would scatter
 * transcripts into a path nobody could find again.
 */
import path from 'node:path'

export interface DefaultCwdInputs {
  /** `PORTABLE_EXECUTABLE_DIR`, set only by the portable build. */
  portableDir?: string
  isPackaged: boolean
  /** `app.getPath('exe')` — the temp path, for a portable build. */
  exePath: string
  /** `process.cwd()`, meaningful only in development. */
  devCwd: string
  /** The user's home directory, used when nothing else applies. */
  home: string
}

export function resolveDefaultCwd(inputs: DefaultCwdInputs): string {
  if (inputs.portableDir) return inputs.portableDir
  if (inputs.isPackaged) return path.dirname(inputs.exePath)
  return inputs.devCwd || inputs.home
}
