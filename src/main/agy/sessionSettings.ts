/**
 * Merging the app's session settings with the user's own settings.json.
 *
 * `agy --settings <file>` REPLACES the user's `~/.gemini/antigravity-cli/settings.json`
 * for the session; it does not merge. Verified 2026-12-07: with a `title` block
 * in the user's file and `--settings {"showTips": true}`, the title hook never
 * ran.
 *
 * So the app must pass the user's whole settings back, with its own keys merged
 * in, through a file it owns. It must never write the user's file: the CLI
 * saves only non-default keys and replaces the file wholesale, so any write
 * from here would be a settings decision taken on the user's behalf.
 *
 * The pure merge is exported separately so it can be unit-tested without a
 * filesystem or Electron.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The user's settings file, relative to the home directory. */
export const USER_SETTINGS_RELATIVE = ['.gemini', 'antigravity-cli', 'settings.json'] as const

export function userSettingsPath(home: string = os.homedir()): string {
  return path.join(home, ...USER_SETTINGS_RELATIVE)
}

/** Reads the user's settings; `{}` when the file is absent or unreadable. */
export function readUserSettings(home: string = os.homedir()): Record<string, unknown> {
  try {
    const parsed = JSON.parse(fs.readFileSync(userSettingsPath(home), 'utf8')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/**
 * Deep-merges `overlay` into `base` without mutating either.
 *
 * Object values merge key-by-key; everything else (arrays included) is
 * replaced. That is what a settings overlay means here: the app overrides
 * `title` wholesale and leaves `trustedWorkspaces` alone.
 */
export function mergeSettings(
  base: Record<string, unknown>,
  overlay: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(overlay)) {
    const current = out[key]
    if (isPlainObject(current) && isPlainObject(value)) {
      out[key] = mergeSettings(current, value)
    } else {
      out[key] = value
    }
  }
  return out
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Writes the merged settings to a file the app owns and returns its path.
 *
 * The file lives under the app's userData directory, so it is never mistaken
 * for the CLI's own file. It is rewritten on every launch and on every
 * settings change; a stale copy is harmless because the path is only handed to
 * the process this app is starting.
 */
export function writeSessionSettings(
  runtimeDir: string,
  base: Record<string, unknown>,
  overlay: Record<string, unknown>,
): string {
  fs.mkdirSync(runtimeDir, { recursive: true })
  const target = path.join(runtimeDir, 'session-settings.json')
  const merged = mergeSettings(base, overlay)
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), 'utf8')
  fs.renameSync(tmp, target)
  return target
}
