/**
 * Watching the CLI's own settings file while the app runs.
 *
 * The app never writes `~/.gemini/antigravity-cli/settings.json`: the CLI
 * documents `--settings` as "for this session only, never saved", and reading
 * the file is all the app needs to rebuild the merged session file.
 *
 * The CLI itself, however, rewrites that file on start-up — verified
 * 2026-12-07 with a throwaway user profile: the JSON is re-serialised and gains
 * a trailing newline with or without `--settings`. That is the CLI's own
 * behaviour. A semantic comparison ignores it; a change that adds, removes or
 * alters a key is surfaced once, so a settings change the user did not make
 * (whatever process made it) is visible rather than silent.
 */
import fs from 'node:fs'
import path from 'node:path'

export interface SettingsChange {
  added: string[]
  removed: string[]
  changed: string[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Key-level difference between two parsed settings objects. */
export function diffSettings(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): SettingsChange {
  const change: SettingsChange = { added: [], removed: [], changed: [] }
  if (!before && !after) return change
  const a = before ?? {}
  const b = after ?? {}
  for (const key of Object.keys(b)) {
    if (!(key in a)) change.added.push(key)
    else if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) change.changed.push(key)
  }
  for (const key of Object.keys(a)) {
    if (!(key in b)) change.removed.push(key)
  }
  return change
}

export function isEmptyChange(change: SettingsChange): boolean {
  return change.added.length === 0 && change.removed.length === 0 && change.changed.length === 0
}

/** One-line description of a change, for a notice. */
export function describeChange(change: SettingsChange): string {
  const parts: string[] = []
  if (change.added.length) parts.push(`added ${change.added.join(', ')}`)
  if (change.removed.length) parts.push(`removed ${change.removed.join(', ')}`)
  if (change.changed.length) parts.push(`changed ${change.changed.join(', ')}`)
  return parts.join('; ')
}

/**
 * Holds the settings as they were before the app started a session, and
 * reports the first semantic change afterwards.
 *
 * A file that does not exist is tracked as null, so the app also notices the
 * CLI creating one.
 */
export class SettingsGuard {
  private readonly file: string
  private readonly onChanged: (change: SettingsChange) => void
  private before: Record<string, unknown> | null = null
  private reported = false

  constructor(file: string, onChanged: (change: SettingsChange) => void) {
    this.file = file
    this.onChanged = onChanged
  }

  /** Records the current contents as the baseline. */
  capture(): void {
    this.before = this.read()
  }

  /** Compares against the baseline; reports at most once per change. */
  check(): void {
    if (this.reported) return
    const now = this.read()
    const change = diffSettings(this.before, now)
    if (isEmptyChange(change)) return
    this.reported = true
    this.onChanged(change)
  }

  /** Where a copy of the baseline is kept when a change is reported. */
  saveSnapshot(dir: string): void {
    try {
      fs.mkdirSync(dir, { recursive: true })
      const target = path.join(dir, 'user-settings.before.json')
      fs.writeFileSync(target, JSON.stringify(this.before, null, 2), 'utf8')
    } catch {
      /* diagnostics only */
    }
  }

  private read(): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown
      return isPlainObject(parsed) ? parsed : null
    } catch {
      return null
    }
  }
}
