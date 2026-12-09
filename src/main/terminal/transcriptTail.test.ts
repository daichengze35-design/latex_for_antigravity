import { describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { newestBrainSince, transcriptPath } from '../agy/cliState'

/** Builds a fake ~/.gemini/antigravity-cli tree under a temp home. */
function fakeHome(): string {
  return mkdtempSync(path.join(tmpdir(), 'agy-studio-'))
}

describe('transcriptPath', () => {
  it('joins the transcript_full file under brain/<id>', () => {
    const home = fakeHome()
    expect(transcriptPath('abc-123', home)).toBe(
      path.join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'abc-123',
        '.system_generated',
        'logs',
        'transcript_full.jsonl',
      ),
    )
  })

  it('refuses path traversal', () => {
    expect(() => transcriptPath('..\\..\\evil', fakeHome())).toThrow()
    expect(() => transcriptPath('a/b', fakeHome())).toThrow()
  })
})

describe('newestBrainSince', () => {
  it('returns null when the brain directory does not exist', () => {
    expect(newestBrainSince(0, fakeHome())).toBeNull()
  })

  it('picks the newest directory written after the cutoff', () => {
    const home = fakeHome()
    const brain = path.join(home, '.gemini', 'antigravity-cli', 'brain')
    mkdirSync(path.join(brain, 'old'), { recursive: true })
    mkdirSync(path.join(brain, 'new'), { recursive: true })
    writeFileSync(path.join(brain, 'new', 'marker'), 'x')
    expect(newestBrainSince(Date.now() - 60_000, home)).toBe('new')
    expect(existsSync(path.join(brain, 'old', 'marker'))).toBe(false)
  })

  it('ignores directories older than the cutoff', () => {
    const home = fakeHome()
    const brain = path.join(home, '.gemini', 'antigravity-cli', 'brain')
    mkdirSync(path.join(brain, 'only'), { recursive: true })
    expect(newestBrainSince(Date.now() + 60_000, home)).toBeNull()
  })
})
