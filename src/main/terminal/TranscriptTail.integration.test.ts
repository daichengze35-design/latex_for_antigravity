/**
 * End-to-end over a real file: a transcript written the way the CLI writes it
 * is followed and turned into the turns the panel renders.
 *
 * The home directory is redirected through USERPROFILE, which is the variable
 * the CLI itself follows.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { LatexUpdate } from '@shared/types'
import { TranscriptTail } from './transcriptTail'

const ID = 'deadbeef-0000-0000-0000-000000000001'

let home = ''
let file = ''
let savedProfile = ''
let savedHome = ''

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tail-'))
  savedProfile = process.env.USERPROFILE ?? ''
  savedHome = process.env.HOME ?? ''
  process.env.USERPROFILE = home
  process.env.HOME = home
  file = path.join(
    home,
    '.gemini',
    'antigravity-cli',
    'brain',
    ID,
    '.system_generated',
    'logs',
    'transcript_full.jsonl',
  )
  fs.mkdirSync(path.dirname(file), { recursive: true })
})

afterEach(() => {
  process.env.USERPROFILE = savedProfile
  process.env.HOME = savedHome
})

function append(record: unknown): void {
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`)
}

function userInput(step: number, text: string): void {
  append({
    step_index: step,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: new Date().toISOString(),
    content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nx\n</ADDITIONAL_METADATA>`,
  })
}

describe('TranscriptTail over a real transcript', () => {
  it('follows an appending file and emits the prompt and its answer', async () => {
    const updates: LatexUpdate[] = []
    const tail = new TranscriptTail((u) => updates.push(u), { pollMs: 20 })
    tail.pinConversation(ID)
    tail.start()

    userInput(0, '写出安培环路定理')
    append({
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      created_at: new Date().toISOString(),
      content: '$$\oint_{\partial S}\mathbf{B}\cdot d\mathbf{l}=\mu_0 I_{in}$$',
    })

    // The tail polls; wait for the answer to arrive rather than for a fixed
    // number of polls, which would be a race on a loaded machine.
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const last = updates.at(-1)
      if (last && last.turns.length === 2) break
      await new Promise((r) => setTimeout(r, 20))
    }
    tail.stop()

    const last = updates.at(-1)
    expect(last?.turns.map((t) => t.role)).toEqual(['user', 'assistant'])
    expect(last?.turns[0]?.text).toBe('写出安培环路定理')
    // TeX is kept exactly as written: the panel converts delimiters for KaTeX,
    // the transcript holds what the model said.
    expect(last?.turns[1]?.text).toContain('\oint_{\partial S}')
    expect(last?.transcriptPath).toBe(file)
    expect(last?.streaming).toBe(true)
  })

  it('re-reads a file that is rewritten in place, not appended to', async () => {
    // Whether the CLI appends or rewrites is not documented; the tail must not
    // depend on the answer. A same-or-shorter rewrite is detected by mtime.
    const updates: LatexUpdate[] = []
    const tail = new TranscriptTail((u) => updates.push(u), { pollMs: 20 })
    tail.pinConversation(ID)
    tail.start()

    userInput(0, 'first question')
    await new Promise((r) => setTimeout(r, 150))

    const rewritten = `${JSON.stringify({
      step_index: 0,
      type: 'USER_INPUT',
      created_at: new Date().toISOString(),
      content: '<USER_REQUEST>\nrewritten\n</USER_REQUEST>',
    })}
`
    const later = new Date(Date.now() + 5000)
    fs.writeFileSync(file, rewritten)
    fs.utimesSync(file, later, later)

    await new Promise((r) => setTimeout(r, 200))
    tail.stop()

    const last = updates.at(-1)
    expect(last?.turns.map((t) => t.text)).toEqual(['rewritten'])
  })

  it('switches file when the hook reports another conversation', async () => {
    const second = 'deadbeef-0000-0000-0000-000000000002'
    const secondFile = file.replace(ID, second)
    fs.mkdirSync(path.dirname(secondFile), { recursive: true })

    const updates: LatexUpdate[] = []
    const tail = new TranscriptTail((u) => updates.push(u), { pollMs: 20 })
    tail.pinConversation(ID)
    tail.start()
    userInput(0, 'first')
    await new Promise((r) => setTimeout(r, 120))

    tail.setState({
      conversationId: second,
      agentState: 'idle',
      cwd: home,
      model: '',
      updatedAt: Date.now(),
    })
    fs.appendFileSync(
      secondFile,
      `${JSON.stringify({
        step_index: 0,
        type: 'USER_INPUT',
        created_at: new Date().toISOString(),
        content: '<USER_REQUEST>\nsecond\n</USER_REQUEST>',
      })}\n`,
    )
    await new Promise((r) => setTimeout(r, 200))
    tail.stop()

    const last = updates.at(-1)
    expect(last?.transcriptPath).toBe(secondFile)
    // The previous conversation is gone from the panel, not merged into it.
    expect(last?.turns.map((t) => t.text)).not.toContain('first')
  })
})
