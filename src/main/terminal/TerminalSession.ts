/**
 * One Antigravity process running in a pseudo-terminal.
 *
 * This does no interpretation of the CLI's output: bytes come out of the PTY
 * and go straight to the renderer's terminal emulator. Because agy believes it
 * is talking to a real terminal, it draws its own banner, prompt box, spinner
 * and status line, and the front-end gets a faithful copy for free.
 */
import * as pty from 'node-pty'
import type { IPty } from 'node-pty'
import type { CreateTerminalOptions, TerminalInfo } from '@shared/types'

export interface TerminalSessionDeps {
  onData: (data: string) => void
  onExit: (exitCode: number | null) => void
}

export interface SpawnExtra {
  /** The proxy to inject, or empty to inherit the environment. */
  proxyUrl?: string
  /** Path to the merged `--settings` file, or empty to skip it. */
  sessionSettingsFile?: string
  /** The JSONL file the title hook appends to. */
  stateFile?: string
}

/**
 * Variables that identify the app's own environment rather than the CLI's.
 *
 * `CI` and `CONTINUOUS_INTEGRATION` would suppress colour and interactivity in
 * any terminal UI. `ELECTRON_RUN_AS_NODE` would make a relaunched Electron into
 * plain Node. TERM is overridden rather than trusted.
 */
const STRIPPED_VARS = ['CI', 'CONTINUOUS_INTEGRATION', 'ELECTRON_RUN_AS_NODE']

export class TerminalSession {
  readonly id: string
  readonly cliPath: string
  info: TerminalInfo

  private term: IPty | null = null
  private deps: TerminalSessionDeps

  constructor(
    id: string,
    cliPath: string,
    opts: CreateTerminalOptions,
    deps: TerminalSessionDeps,
  ) {
    this.id = id
    this.cliPath = cliPath
    this.deps = deps
    this.info = {
      id,
      cwd: opts.cwd ?? process.cwd(),
      cols: opts.cols ?? 80,
      rows: opts.rows ?? 24,
      status: 'running',
      startedAt: Date.now(),
      cliPath,
    }
  }

  /** Builds the environment the CLI is launched with. Exposed for testing. */
  static buildEnv(
    base: NodeJS.ProcessEnv = process.env,
    extra: SpawnExtra = {},
  ): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(base)) {
      if (typeof v === 'string') env[k] = v
    }
    // A terminal name is what makes the CLI choose its interactive TUI rather
    // than falling back to non-interactive output.
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'
    for (const key of STRIPPED_VARS) delete env[key]

    // agy.exe is a Go program: it reads HTTP(S)_PROXY and ignores the Windows
    // system proxy (WinINET). Setting both spellings is deliberate — Go's
    // net/http honours the lowercase form too on some builds.
    const proxy = extra.proxyUrl?.trim()
    if (proxy) {
      env.HTTP_PROXY = proxy
      env.HTTPS_PROXY = proxy
      env.http_proxy = proxy
      env.https_proxy = proxy
    }

    if (extra.stateFile) env.AGY_STUDIO_STATE_FILE = extra.stateFile
    return env
  }

  /** The argv for this session. Exposed for testing. */
  static buildArgs(opts: CreateTerminalOptions, extra: SpawnExtra): string[] {
    const args: string[] = []
    if (extra.sessionSettingsFile) args.push('--settings', extra.sessionSettingsFile)
    // `--continue` and `--conversation` are alternative ways to reopen history;
    // an explicit id wins, since it names exactly the conversation asked for.
    if (opts.resumeConversationId) args.push('--conversation', opts.resumeConversationId)
    else if (opts.continueLast) args.push('--continue')
    return args
  }

  spawn(args: string[], extra: SpawnExtra = {}): void {
    const env = TerminalSession.buildEnv(process.env, extra)

    this.term = pty.spawn(this.cliPath, args, {
      name: 'xterm-256color',
      cols: this.info.cols,
      rows: this.info.rows,
      cwd: this.info.cwd,
      env,
      // No `encoding` here on purpose: node-pty rejects it on Windows, and
      // ConPTY already emits UTF-8.
    })

    this.term.onData((data) => this.deps.onData(data))
    this.term.onExit(({ exitCode }) => {
      this.info = { ...this.info, status: 'exited', exitCode }
      this.deps.onExit(exitCode)
    })
  }

  write(data: string): void {
    this.term?.write(data)
  }

  resize(cols: number, rows: number): void {
    if (cols < 1 || rows < 1) return
    this.info = { ...this.info, cols, rows }
    try {
      this.term?.resize(cols, rows)
    } catch {
      // The process can exit between the check and the resize.
    }
  }

  kill(): void {
    const term = this.term
    if (!term) return
    this.term = null
    try {
      term.kill()
    } catch {
      // node-pty on Windows occasionally throws during teardown.
    }
  }
}
