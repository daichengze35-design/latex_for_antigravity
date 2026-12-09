/**
 * Follows one conversation's transcript and publishes turns for the panel.
 *
 * Read-only: nothing here writes to Antigravity's storage. The file is polled
 * for growth and parsed line by line, with a partial trailing line carried over
 * — the CLI writes each record with a single append, but a read can still land
 * mid-record.
 *
 * Three sources decide which conversation is being followed, in priority order:
 *
 *  1. `conversation_id` from the title hook — authoritative, changes the moment
 *     the user runs `/resume`, `/fork` or `/clear`.
 *  2. A conversation id given explicitly (resuming by id).
 *  3. The newest `brain/<id>/` directory since the terminal started — a
 *     fallback for sessions the hook has not reported yet, with the limitation
 *     that it cannot tell two sessions in the same directory apart.
 */
import fs from 'node:fs'
import type { ConversationState, LatexUpdate } from '@shared/types'
import { newestBrainSince, transcriptPath } from '../agy/cliState'
import { TranscriptAccumulator, type TranscriptRecord } from './transcriptParse'

const POLL_MS = 600
/** A change within this window means the last turn is presumably still arriving. */
const STREAMING_WINDOW_MS = 1500
/**
 * Slack allowed on the fallback window. A transcript is written well after its
 * terminal starts; without slack, clock granularity alone could exclude the
 * file belonging to this very session.
 */
const START_SLACK_MS = 2000

export class TranscriptTail {
  private onUpdate: (update: LatexUpdate) => void
  private pollMs: number
  private startedAt: number
  private timer: NodeJS.Timeout | null = null

  private accumulator = new TranscriptAccumulator()
  /** The transcript currently being followed, or null. */
  private file: string | null = null
  private offset = 0
  private remainder = ''
  /** Size and mtime of the file as of the last read, to notice a rewrite. */
  private lastSize = -1
  private lastMtime = -1
  private conversationId = ''
  private state: ConversationState | null = null
  private forcedEmit = false

  constructor(
    onUpdate: (update: LatexUpdate) => void,
    opts: { startedAt?: number; pollMs?: number } = {},
  ) {
    this.onUpdate = onUpdate
    this.pollMs = opts.pollMs ?? POLL_MS
    this.startedAt = opts.startedAt ?? Date.now()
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

  /**
   * The CLI reported a state change. A different conversation id switches the
   * file immediately rather than at the next poll: the panel should follow the
   * terminal, not trail it.
   */
  setState(state: ConversationState): void {
    this.state = state
    if (state.conversationId && state.conversationId !== this.conversationId) {
      this.conversationId = state.conversationId
      this.follow(null, true)
      return
    }
    this.tick()
  }

  /** Resuming by id before the hook has fired. */
  pinConversation(conversationId: string): void {
    if (!conversationId || conversationId === this.conversationId) return
    this.conversationId = conversationId
    this.follow(null, true)
  }

  /**
   * Re-reads the whole conversation and pushes it. Called when the panel is
   * opened: the tail only holds what it saw while running, which for a session
   * already under way is almost nothing.
   */
  reload(): void {
    this.offset = 0
    this.remainder = ''
    this.lastSize = -1
    this.lastMtime = -1
    this.accumulator.reset()
    this.forcedEmit = true
    this.follow(this.file, false)
  }

  private tick(): void {
    const target = this.resolveFile()
    if (target === null) return
    if (target !== this.file) {
      this.follow(target, true)
      return
    }
    this.detectRewrite()
    this.readNew()
    this.maybeEmit()
  }

  /**
   * Which transcript this tail should be reading.
   *
   * An explicit id wins. Without one, the newest session directory since the
   * terminal started is used — re-chosen on every poll, because the transcript
   * being written stays the newest, and settling on a file once would stop the
   * panel following the moment the session is written to again.
   */
  private resolveFile(): string | null {
    if (this.conversationId) {
      try {
        return transcriptPath(this.conversationId)
      } catch {
        return null
      }
    }
    const id = newestBrainSince(this.startedAt - START_SLACK_MS)
    if (!id) return null
    try {
      return transcriptPath(id)
    } catch {
      return null
    }
  }

  /** Switches to a transcript, optionally reading it from the top. */
  private follow(file: string | null, fromTop: boolean): void {
    if (file === null) {
      if (this.forcedEmit) this.emit()
      return
    }
    if (file !== this.file) {
      this.file = file
      if (fromTop) {
        this.offset = 0
        this.remainder = ''
        this.accumulator.reset()
      }
    }
    this.detectRewrite()
    this.readNew()
    // Pushed even when the transcript has no turns yet. Leaving the previous
    // conversation on screen is the one outcome that is certainly wrong.
    if (this.forcedEmit || fromTop) this.emit()
    else this.maybeEmit()
  }

  /*
   * The CLI may append to a transcript or rewrite it in place — the record
   * format does not say which, and both have been seen in the wild. Appending
   * is the normal case; a rewrite is detected by a file that is now shorter
   * than what has already been read, or whose mtime moved without its size
   * growing. Either way the whole file is parsed again from the top, because
   * an incremental read would leave the panel showing records that no longer
   * exist.
   */
  private detectRewrite(): void {
    if (!this.file) return
    let stat: fs.Stats
    try {
      stat = fs.statSync(this.file)
    } catch {
      return
    }
    const shrank = stat.size < this.offset
    const touched = stat.mtimeMs !== this.lastMtime && stat.size <= this.lastSize
    if (this.lastSize >= 0 && (shrank || (touched && stat.size > 0))) {
      this.offset = 0
      this.remainder = ''
      this.accumulator.reset()
    }
    this.lastSize = stat.size
    this.lastMtime = stat.mtimeMs
  }

  private readNew(): void {
    if (!this.file) return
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
        // Explicit UTF-8: the Windows default code page mangles CJK content.
        text = this.remainder + buf.subarray(0, read).toString('utf8')
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      // Rotated, not written yet, or locked mid-append.
      return
    }

    const lines = text.split('\n')
    this.remainder = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let record: TranscriptRecord
      try {
        record = JSON.parse(trimmed) as TranscriptRecord
      } catch {
        continue
      }
      this.accumulator.push(record)
    }
  }

  private maybeEmit(): void {
    if (!this.accumulator.changed) return
    this.emit()
  }

  private emit(): void {
    this.forcedEmit = false
    const { turns, streaming } = this.accumulator.snapshot(STREAMING_WINDOW_MS)
    this.onUpdate({
      turns,
      streaming,
      transcriptPath: this.file ?? '',
      state: this.state,
    })
  }
}
