/**
 * Where Antigravity keeps its data, and how a conversation maps to a transcript.
 *
 * Verified 2026-12-07 on agy 1.5.25:
 *
 *   ~/.gemini/antigravity-cli/
 *     brain/<conversation-id>/.system_generated/logs/transcript.jsonl
 *     brain/<conversation-id>/.system_generated/logs/transcript_full.jsonl
 *
 * The two differ only in how `tool_calls.args` is encoded — `transcript.jsonl`
 * stringifies every value, `transcript_full.jsonl` keeps the original types.
 * We read the full one: the panel only uses `content`, but a truthful file is
 * the better source when the parser later needs a tool's arguments.
 *
 * Note the state payload's `transcript_path` is NOT trustworthy before a
 * conversation exists: it reads `.../brain/.system_generated/logs/transcript.jsonl`,
 * with the id segment missing. Always join from `conversation_id`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * The home directory the CLI uses.
 *
 * `os.homedir()` caches the Windows profile path, so a test that points a
 * process at a throwaway profile cannot redirect it. Reading the environment on
 * every call keeps `home` an honest default, and it is what the CLI itself
 * follows.
 */
function defaultHome(): string {
  return process.env.USERPROFILE || process.env.HOME || os.homedir()
}

/** `~/.gemini/antigravity-cli`, overridable for tests. */
export function cliDataRoot(home: string = defaultHome()): string {
  return path.join(home, '.gemini', 'antigravity-cli')
}

export function brainRoot(home: string = defaultHome()): string {
  return path.join(cliDataRoot(home), 'brain')
}

/** The transcript for one conversation. */
export function transcriptPath(conversationId: string, home: string = defaultHome()): string {
  if (!/^[A-Za-z0-9-]+$/.test(conversationId)) {
    throw new Error(`Refusing a conversation id that is not a plain id: ${conversationId}`)
  }
  return path.join(
    brainRoot(home),
    conversationId,
    '.system_generated',
    'logs',
    'transcript_full.jsonl',
  )
}

/**
 * The conversation directory written most recently at or after `sinceMs`.
 *
 * The fallback when no conversation id has been reported yet. Antigravity
 * scopes conversations to the working directory, so in a single-window setup
 * this is the session the terminal is running. It cannot tell two sessions in
 * the same directory apart — that is exactly why it is only a fallback.
 */
export function newestBrainSince(sinceMs: number, home: string = defaultHome()): string | null {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(brainRoot(home), { withFileTypes: true })
  } catch {
    return null
  }
  let best: { id: string; mtime: number } | null = null
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = path.join(brainRoot(home), entry.name)
    try {
      const stat = fs.statSync(dir)
      if (stat.mtimeMs < sinceMs) continue
      if (!best || stat.mtimeMs > best.mtime) best = { id: entry.name, mtime: stat.mtimeMs }
    } catch {
      /* raced with a delete */
    }
  }
  return best?.id ?? null
}
