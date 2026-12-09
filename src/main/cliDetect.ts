/**
 * Locating the `agy` executable.
 *
 * `agy` is a standalone Go binary, not an npm package. The official installer
 * puts it at %LOCALAPPDATA%\agy\bin\agy.exe. A user-made `~/bin/agy.cmd` may
 * also exist as a proxy wrapper; it is deliberately NOT used here — the app
 * injects the proxy into the PTY environment itself, so that every argument
 * avoids cmd.exe quoting entirely.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CliDetection, ConversationSummary } from '@shared/types'

const EXE = process.platform === 'win32' ? 'agy.exe' : 'agy'

/** Candidate executable paths, most specific first. */
export function cliCandidates(configuredPath?: string): string[] {
  const out: string[] = []
  if (configuredPath && configuredPath.trim()) out.push(configuredPath.trim())

  const home = os.homedir()
  const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')

  // Official installers.
  out.push(path.join(localAppData, 'agy', 'bin', EXE))
  if (process.platform !== 'win32') {
    out.push('/usr/local/bin/agy', '/opt/homebrew/bin/agy', path.join(home, '.local', 'bin', 'agy'))
  }
  // A PATH copy, for a non-standard install.
  out.push(path.join(home, 'bin', EXE))
  return out
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

/** Runs `<cli> --version` and returns the trimmed output. */
export function probeVersion(cliPath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(cliPath, ['--version'], { timeout: 20_000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(undefined)
      const v = String(stdout).trim()
      resolve(v || undefined)
    })
  })
}

/**
 * Resolve the CLI, verifying the winner actually executes. A path that exists
 * but fails to run is treated as unavailable so the settings UI can surface it
 * rather than failing later when a terminal is opened.
 */
export async function detectCli(configuredPath?: string): Promise<CliDetection> {
  const searched = cliCandidates(configuredPath)
  for (const candidate of searched) {
    if (!isFile(candidate)) continue
    const version = await probeVersion(candidate)
    if (version) return { available: true, path: candidate, version, searched }
  }

  // Fall back to a PATH lookup.
  const onPath = await new Promise<string | undefined>((resolve) => {
    execFile(
      process.platform === 'win32' ? 'where' : 'which',
      ['agy'],
      { timeout: 10_000, windowsHide: true },
      (err, stdout) => resolve(err ? undefined : String(stdout).split(/\r?\n/)[0]?.trim()),
    )
  })
  if (onPath) {
    const version = await probeVersion(onPath)
    if (version) return { available: true, path: onPath, version, searched }
  }

  return {
    available: false,
    searched,
    error:
      'Antigravity CLI (agy) not found. Install it (https://antigravity.google/docs/install) or set its path in Settings.',
  }
}

/**
 * `agy models` prints one `id<TAB>Display Name` line per model, preceded by a
 * "Fetching available models..." line. Returns the ids.
 */
export function listModels(cliPath: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile(
      cliPath,
      ['models'],
      { timeout: 30_000, windowsHide: true, env: { ...process.env } },
      (err, stdout) => {
        if (err) return resolve([])
        const ids = String(stdout)
          .split(/\r?\n/)
          .map((line) => line.split('\t')[0]?.trim() ?? '')
          .filter((id) => /^[a-z0-9][a-z0-9._-]*$/i.test(id) && id !== 'Fetching')
        resolve(ids)
      },
    )
  })
}

/* ------------------------------------------------------------ conversations */

/**
 * Parses `agy conversations list --limit 0` into records.
 *
 * The table is one header line, then one line per conversation:
 *
 *   ID                                    SIZE      MODIFIED          STATUS  TITLE
 *   d5a780b0-b998-4456-9119-b470b45ffc83  15.6 MB   2026-12-07 22:00  idle    论文
 *
 * Columns are separated by two or more spaces, except the last one: a title
 * may contain a single space of its own. Parsing by column position rather
 * than by split keeps both cases right, and skips anything that does not look
 * like a row — the CLI may add a footer or a new column.
 */
export function parseConversationList(stdout: string): ConversationSummary[] {
  const out: ConversationSummary[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+(.*)$/i.exec(
      line.trim(),
    )
    if (!m) continue
    const id = m[1]!
    const rest = m[2]!.trim()
    // SIZE, MODIFIED, STATUS, TITLE — the title is the only free-text column
    // and takes whatever remains after the three structured ones.
    const cols = /^(\S+(?:\s\S+)?)\s{2,}(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})\s{2,}(\S+)(?:\s{2,}(.*))?$/.exec(
      rest,
    )
    if (!cols) continue
    out.push({
      id,
      title: (cols[5] ?? '').trim(),
      modifiedAt: parseLocalTimestamp(`${cols[2]} ${cols[3]}`),
      sizeBytes: parseSize(cols[1]!),
      status: cols[4]!,
    })
  }
  return out
}

/**
 * `2026-12-07 22:00` as epoch ms.
 *
 * The listing prints local time with no zone, so it is read as local rather
 * than as UTC — the only reading under which "modified a minute ago" is true.
 */
export function parseLocalTimestamp(stamp: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(stamp.trim())
  if (!m) return 0
  const [, y, mo, d, h, mi, se] = m
  return new Date(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(se ?? '0'),
  ).getTime()
}

/** `15.6 MB` → bytes. Only ever used for display, so an unknown suffix is 0. */
export function parseSize(text: string): number {
  const m = /^([\d.]+)\s*(B|KB|MB|GB)?$/i.exec(text.trim())
  if (!m) return 0
  const factor: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }
  const unit = (m[2] ?? 'B').toUpperCase()
  return Math.round(Number(m[1]) * (factor[unit] ?? 1))
}

/** Runs `agy conversations list --limit 0`. Never throws; an empty list on error. */
export function listConversations(cliPath: string): Promise<ConversationSummary[]> {
  return new Promise((resolve) => {
    execFile(
      cliPath,
      ['conversations', 'list', '--limit', '0', '--sort', 'age'],
      { timeout: 30_000, windowsHide: true, env: { ...process.env } },
      (err, stdout) => {
        if (err) return resolve([])
        resolve(parseConversationList(String(stdout)))
      },
    )
  })
}
