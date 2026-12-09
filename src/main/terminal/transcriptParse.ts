/**
 * Turning Antigravity's transcript records into turns for the formulas panel.
 *
 * The record format, as observed from transcripts the CLI writes:
 *
 *   {"type":"USER_INPUT","source":"USER_EXPLICIT","content":"<USER_REQUEST>…</USER_REQUEST>\n<ADDITIONAL_METADATA>…"}
 *   {"type":"PLANNER_RESPONSE","source":"MODEL","content":"…"}              // an answer
 *   {"type":"PLANNER_RESPONSE","source":"MODEL","tool_calls":[…]}           // a working step
 *   {"type":"GENERIC","source":"MODEL","content":"Command output:\nhi"}     // a tool result
 *
 * Three consequences, each of which is a rule here:
 *
 *  - A prompt is wrapped. Only the inside of `<USER_REQUEST>` is the user's
 *    words; the metadata after it is the CLI talking to the model.
 *  - Tool output is a `GENERIC` record with a `content` string, indistinguishable
 *    from an answer by shape alone. It is excluded by type, not by inspection.
 *  - One prompt can produce several `PLANNER_RESPONSE` records: the model
 *    narrates while it works, calls a tool, and only the last record answers.
 *    The panel keeps the last one — a later answer replaces an earlier one, and
 *    a record that calls a tool clears whatever was said before it.
 *
 * Everything is a pure function of the records, so the whole module is testable
 * without a filesystem.
 */
import type { ConversationTurn } from '@shared/types'

export interface TranscriptRecord {
  step_index?: number
  source?: string
  type?: string
  status?: string
  created_at?: string
  content?: unknown
  tool_calls?: unknown
  model?: string
  [key: string]: unknown
}

/** `<USER_REQUEST>` … `</USER_REQUEST>`, with surrounding whitespace. */
const USER_REQUEST = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/

/**
 * The user's own words from a prompt record.
 *
 * Falls back to the whole content when the record carries no wrapper at all:
 * that is what an older CLI or a scripted client writes, and dropping it would
 * leave a hole in the conversation.
 */
export function unwrapUserRequest(content: string): string {
  const match = USER_REQUEST.exec(content)
  return (match?.[1] ?? content).trim()
}

export function timestampMs(createdAt?: string): number {
  const parsed = createdAt ? Date.parse(createdAt) : Number.NaN
  return Number.isFinite(parsed) ? parsed : Date.now()
}

function hasToolCalls(record: TranscriptRecord): boolean {
  return Array.isArray(record.tool_calls) && record.tool_calls.length > 0
}

/**
 * Record types that carry a model answer.
 *
 * A whitelist rather than "anything with content": `GENERIC` is a tool result,
 * and a future type such as a thinking block must not be mistaken for an answer
 * just because it happens to have a `content` string.
 */
const ANSWER_TYPES = new Set(['PLANNER_RESPONSE', 'AGENT_RESPONSE', 'MODEL_RESPONSE'])

function textOf(record: TranscriptRecord): string {
  return typeof record.content === 'string' ? record.content : ''
}

/**
 * A key that identifies one record. `step_index` is unique per transcript, so
 * it is the whole key; `created_at` is included only so a transcript that
 * restarts its numbering cannot collide across sessions.
 */
export function recordKey(record: TranscriptRecord): string {
  return `${record.type ?? ''}|${record.step_index ?? ''}|${record.created_at ?? ''}`
}

export class TranscriptAccumulator {
  private turns: ConversationTurn[] = []
  private seen = new Set<string>()
  /** Index of the assistant turn the next assistant record belongs to. */
  private assistantTurn: number | null = null
  /** Epoch ms of the last record that changed what the panel shows. */
  lastChangeAt = 0
  /** Number of records that produced a visible change since the last snapshot. */
  private dirty = false

  /** Returns true when the record produced a visible change. */
  push(record: TranscriptRecord): boolean {
    const key = recordKey(record)
    if (this.seen.has(key)) return false
    this.seen.add(key)

    if (record.type === 'USER_INPUT') {
      const text = unwrapUserRequest(textOf(record))
      if (!text) return false
      this.turns.push({ role: 'user', text, at: timestampMs(record.created_at) })
      this.assistantTurn = null
      this.touch()
      return true
    }

    // A tool result. Tool output is not something the user said or the model
    // answered, and it is where a `GENERIC` record's text comes from.
    if (record.type === 'GENERIC') return false
    if (!record.type || !ANSWER_TYPES.has(record.type)) return false

    if (record.tool_calls !== undefined && hasToolCalls(record)) {
      // The model is working. Whatever it narrated before the call was on the
      // way to an answer, and an interrupted turn ends on exactly this record —
      // so the commentary goes, and is not restored if no answer follows.
      if (this.assistantTurn !== null && this.turns[this.assistantTurn]) {
        this.turns[this.assistantTurn]!.text = ''
        this.touch()
      }
      return true
    }

    const text = textOf(record)
    if (!text) return false

    if (this.assistantTurn !== null && this.turns[this.assistantTurn]) {
      // Another answer to the same prompt: the later record is the answer.
      this.turns[this.assistantTurn]!.text = text
    } else {
      this.turns.push({ role: 'assistant', text, at: timestampMs(record.created_at) })
      this.assistantTurn = this.turns.length - 1
    }
    this.touch()
    return true
  }

  private touch(): void {
    this.lastChangeAt = Date.now()
    this.dirty = true
  }

  /** Snapshot for the renderer. Empty assistant turns are dropped. */
  snapshot(streamingWindowMs: number): { turns: ConversationTurn[]; streaming: boolean } {
    this.dirty = false
    return {
      turns: this.turns
        .filter((turn) => turn.role === 'user' || turn.text !== '')
        .map((turn) => ({ ...turn })),
      streaming: Date.now() - this.lastChangeAt < streamingWindowMs,
    }
  }

  /** Whether a snapshot is worth sending. */
  get changed(): boolean {
    return this.dirty
  }

  reset(): void {
    this.turns = []
    this.seen.clear()
    this.assistantTurn = null
    this.lastChangeAt = 0
    this.dirty = false
  }
}
