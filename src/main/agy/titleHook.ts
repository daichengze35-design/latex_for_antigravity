/**
 * The `title` hook: the app's only reliable way to learn which conversation the
 * terminal is showing.
 *
 * Antigravity runs whatever command is configured under `title` whenever the
 * agent state changes, pipes a JSON payload to its stdin, and uses its stdout as
 * the terminal title. Verified 2026-12-07 on agy 1.5.25: payload includes
 * `conversation_id`, `agent_state`, `cwd` and `model`.
 *
 * Two constraints shape this module:
 *
 *  - agy on Windows runs the command through `cmd /c`, so the hook is a small
 *    .cmd that shells out to Node. A .cmd alone cannot parse JSON reliably.
 *  - The payload arrives on stdin and the command must print a title and exit.
 *    It cannot talk back to the app over a pipe, so it appends each payload to
 *    a per-instance JSONL file that the main process tails.
 *
 * The app's own settings.json is merged in by `sessionSettings`; nothing here
 * writes the user's settings file.
 */
import fs from 'node:fs'
import path from 'node:path'

/** The state file one terminal instance writes. */
export function stateFileName(instanceId: string): string {
  return `state-${instanceId}.jsonl`
}

/**
 * Script sources. Kept as strings so they can be written on demand and matched
 * by a test without a filesystem.
 */
export function titleScriptSource(): string {
  // Reads stdin to EOF, appends one line, prints a short title.
  // Deliberately ASCII-only: it travels through cmd.exe.
  return `'use strict'
const fs = require('fs')
const out = process.env.AGY_STUDIO_STATE_FILE
let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => { buf += d })
process.stdin.on('end', () => {
  let s = {}
  try { s = JSON.parse(buf) } catch {}
  if (out) {
    try { fs.appendFileSync(out, JSON.stringify(s) + '\\n') } catch {}
  }
  const id = String(s.conversation_id || '')
  const st = String(s.agent_state || '')
  process.stdout.write('agy ' + (id ? id.slice(0, 8) : '-') + ' ' + st)
})
`
}

export function titleCmdSource(scriptPath: string): string {
  // %~dp0 keeps the path relative to the .cmd itself, so the app directory can
  // move. Quoting is cmd.exe quoting, not PowerShell.
  return [
    '@echo off',
    'setlocal',
    `node "%~dp0${path.basename(scriptPath)}"`,
    'endlocal',
  ].join('\r\n') + '\r\n'
}

/**
 * Writes `title.js` and `title.cmd` into `dir` and returns the .cmd path, which
 * is what the CLI is configured to run.
 */
export function installTitleHook(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  const jsPath = path.join(dir, 'title.js')
  const cmdPath = path.join(dir, 'title.cmd')
  fs.writeFileSync(jsPath, titleScriptSource(), 'utf8')
  fs.writeFileSync(cmdPath, titleCmdSource(jsPath), 'utf8')
  return cmdPath
}

/** The `title` block handed to `--settings`. */
export function titleSettingsBlock(cmdPath: string): Record<string, unknown> {
  return { title: { type: 'command', command: cmdPath, enabled: true } }
}
