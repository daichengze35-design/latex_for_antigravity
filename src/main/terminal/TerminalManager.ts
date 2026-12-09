/**
 * Registry of pseudo-terminal sessions.
 *
 * One window drives one CLI process; the map exists so a session can be
 * replaced (new session, changed working directory) without leaking the old
 * process, its title hook state file or its transcript reader.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { TerminalSession, type SpawnExtra } from './TerminalSession'
import { TranscriptTail } from './transcriptTail'
import { SessionStateTail } from '../agy/sessionState'
import { stateFileName } from '../agy/titleHook'
import type { CreateTerminalOptions, ConversationState, LatexUpdate, TerminalInfo } from '@shared/types'

export interface TerminalManagerDeps {
  onData: (id: string, data: string) => void
  onExit: (id: string, exitCode: number | null) => void
  onLatex: (id: string, update: LatexUpdate) => void
  /** Where hook state files live. */
  runtimeDir: string
  /** The merged session settings file, or empty to skip `--settings`. */
  sessionSettingsFile: string
  /** Proxy to inject, or empty. */
  proxyUrl: string
}

export class TerminalManager {
  private sessions = new Map<string, TerminalSession>()
  private tails = new Map<string, TranscriptTail>()
  private stateTails = new Map<string, SessionStateTail>()
  private deps: TerminalManagerDeps

  constructor(deps: TerminalManagerDeps) {
    this.deps = deps
  }

  create(cliPath: string, opts: CreateTerminalOptions, args: string[]): TerminalInfo {
    const id = randomUUID()
    const stateFile = path.join(this.deps.runtimeDir, stateFileName(id))
    // A state file left by a previous run with the same id cannot exist (ids are
    // random uuids), but truncating is cheap insurance against a stale tail
    // reading another session's payload.
    try {
      fs.writeFileSync(stateFile, '', { flag: 'wx' })
    } catch {
      /* already exists; the tail starts at its end anyway */
    }

    const session = new TerminalSession(id, cliPath, opts, {
      onData: (data) => this.deps.onData(id, data),
      onExit: (exitCode) => {
        this.stopTails(id)
        this.deps.onExit(id, exitCode)
      },
    })
    this.sessions.set(id, session)

    const extra: SpawnExtra = {
      proxyUrl: this.deps.proxyUrl,
      sessionSettingsFile: this.deps.sessionSettingsFile,
      stateFile,
    }
    session.spawn([...TerminalSession.buildArgs(opts, extra), ...args], extra)

    const tail = new TranscriptTail((update) => this.deps.onLatex(id, update), {
      startedAt: session.info.startedAt,
    })
    this.tails.set(id, tail)

    const stateTail = new SessionStateTail(stateFile, (state: ConversationState) => {
      tail.setState(state)
    })
    this.stateTails.set(id, stateTail)
    stateTail.start()
    tail.start()

    return session.info
  }

  get(id: string): TerminalSession | undefined {
    return this.sessions.get(id)
  }

  private require(id: string): TerminalSession {
    const session = this.sessions.get(id)
    if (!session) throw new Error(`Unknown terminal: ${id}`)
    return session
  }

  write(id: string, data: string): void {
    this.require(id).write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    this.require(id).resize(cols, rows)
  }

  list(): TerminalInfo[] {
    return [...this.sessions.values()].map((s) => s.info)
  }

  reloadLatex(id: string): void {
    this.tails.get(id)?.reload()
  }

  /** Pins a tail to a conversation before the hook has reported one. */
  pinConversation(id: string, conversationId: string): void {
    this.tails.get(id)?.pinConversation(conversationId)
  }

  private stopTails(id: string): void {
    this.tails.get(id)?.stop()
    this.tails.delete(id)
    this.stateTails.get(id)?.stop()
    this.stateTails.delete(id)
  }

  kill(id: string): void {
    const session = this.sessions.get(id)
    if (!session) return
    session.kill()
    this.stopTails(id)
    this.sessions.delete(id)
    // The state file has served its purpose.
    try {
      fs.unlinkSync(path.join(this.deps.runtimeDir, stateFileName(id)))
    } catch {
      /* already gone */
    }
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id)
  }
}
