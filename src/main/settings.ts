/**
 * Settings persistence for the app itself.
 *
 * Deliberately a small hand-rolled JSON store rather than electron-store: the
 * surface is a dozen primitive fields, and this keeps the main bundle
 * dependency-free.
 *
 * This file never touches the CLI's own settings.json — see agy/sessionSettings.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'

let cache: Settings | null = null

function file(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function getSettings(): Settings {
  if (cache) return cache
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<Settings>
    // Merge so a settings file written by an older version still loads.
    cache = { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    cache = { ...DEFAULT_SETTINGS }
  }
  return cache
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  cache = next
  const target = file()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  // Write-then-rename so a crash mid-write cannot leave a truncated file.
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
  fs.renameSync(tmp, target)
  return next
}

/** The app's private runtime directory, for hook scripts and state files. */
export function runtimeDir(): string {
  return path.join(app.getPath('userData'), 'runtime')
}
