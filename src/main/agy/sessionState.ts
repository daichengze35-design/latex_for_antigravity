/**
 * Tails the JSONL state file written by the `title` hook.
 *
 * Read-only and incremental, in the same shape as the transcript tail: offset,
 * remainder, poll. The payload is small (a few hundred bytes per state change),
 * so a short poll interval is cheap.
 */
import fs from 'node:fs'
import type { AgentState, ConversationState } from '@shared/types'

const POLL_MS = 400

const KNOWN_STATES: AgentState[] = [
  'idle',
  'working',
  'tool_use',
  'reviewing',
  'authenticating',
  'initializing',
  'error',
]

export interface HookPayload {
  conversation_id?: unknown
  agent_state?: unknown
  cwd?: unknown
  model?: unknown
}

function asState(value: unknown): AgentState {
  const s = typeof value === 'string' ? value : ''
  return (KNOWN_STATES as string[]).includes(s) ? (s as AgentState) : 'unknown'
}

function modelName(model: unknown): string {
  if (!model || typeof model !== 'object') return ''
  const m = model as Record<string, unknown>
  return typeof m.display_name === 'string'
    ? m.display_name
    : typeof m.id === 'string'
      ? m.id
      : ''
}

/** Converts one hook payload into the domain type, or null when unusable. */
export function toConversationState(raw: HookPayload, at: number): ConversationState | null {
  const id = typeof raw.conversation_id === 'string' ? raw.conversation_id.trim() : ''
  if (!id) return null
  return {
    conversationId: id,
    agentState: asState(raw.agent_state),
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    model: modelName(raw.model),
    updatedAt: at,
  }
}

export class SessionStateTail {
  private file: string
  private onState: (state: ConversationState) => void
  private pollMs: number
  private timer: NodeJS.Timeout | null = null
  private offset = 0
  private remainder = ''
  private latest: ConversationState | null = null

  constructor(file: string, onState: (state: ConversationState) => void, pollMs = POLL_MS) {
    this.file = file
    this.onState = onState
    this.pollMs = pollMs
  }

  /** The newest state seen so far. */
  get current(): ConversationState | null {
    return this.latest
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.pollMs)
    this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Reads anything new without waiting for the next poll. */
  poll(): void {
    this.tick()
  }

  private tick(): void {
    let text: string
    try {
      const stat = fs.statSync(this.file)
      if (stat.size <= this.offset) return
      const fd = fs.openSync(this.file, 'r')
      try {
        const length = stat.size - this.offset
        const buf = Buffer.alloc(length)
        const read = fs.readSync(fd, buf, 0, length, this.offset)
        this.offset += read
        text = this.remainder + buf.subarray(0, read).toString('utf8')
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      // The hook has not written yet, or the file is mid-append.
      return
    }

    const lines = text.split('\n')
    this.remainder = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let raw: HookPayload
      try {
        raw = JSON.parse(trimmed) as HookPayload
      } catch {
        continue
      }
      const state = toConversationState(raw, Date.now())
      if (!state) continue
      this.latest = state
      this.onState(state)
    }
  }
}
