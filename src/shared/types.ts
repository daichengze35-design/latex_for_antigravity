/**
 * Domain model shared by main, preload and renderer.
 *
 * The app is a front-end for the real Antigravity CLI terminal UI: `agy` runs
 * in a pseudo-terminal, its bytes are forwarded verbatim to xterm.js, and the
 * user's keystrokes go straight back. Nothing about the interface is
 * reconstructed here.
 *
 * The one thing a terminal cannot do is typeset maths. Alongside the terminal
 * we surface the conversation `agy` records under
 * `~/.gemini/antigravity-cli/brain/<conversation_id>/.system_generated/logs/`
 * so a panel can render its formulas with KaTeX.
 */

/* ---------------------------------------------------------------- terminal */

export type TerminalStatus = 'running' | 'exited'

export interface TerminalInfo {
  id: string
  cwd: string
  cols: number
  rows: number
  status: TerminalStatus
  startedAt: number
  exitCode?: number | null
  /** The executable actually used. */
  cliPath: string
}

export interface CreateTerminalOptions {
  cwd?: string
  cols?: number
  rows?: number
  /** Extra CLI arguments, already split into an argv array. */
  args?: string[]
  /** Resume a conversation by id (`--conversation <id>`). */
  resumeConversationId?: string
  /** Start the conversation the CLI would resume with `--continue`. */
  continueLast?: boolean
}

/** Pushed main -> renderer. `data` is raw PTY output, escape sequences and all. */
export type TerminalEvent =
  | { kind: 'data'; data: string }
  | { kind: 'exit'; exitCode: number | null }
  | { kind: 'spawned'; info: TerminalInfo }

/* ------------------------------------------------------------ conversation */

/**
 * One turn of the conversation, as recorded in the CLI's transcript.
 *
 * Only prose is kept. Tool calls, tool output (`type: "GENERIC"` records) and
 * the commentary a model writes while it works are deliberately not turns: a
 * turn that ran tools reports what it ended up saying about the prompt that
 * opened it.
 */
export interface ConversationTurn {
  role: 'user' | 'assistant'
  /** Raw text, still containing $…$ and $$…$$ delimiters. */
  text: string
  /** Epoch ms the turn's record was written. */
  at: number
}

/**
 * What the CLI says it is doing, from the `title` hook's state payload.
 * Mirrors `agent_state` in the official status-line schema.
 */
export type AgentState =
  | 'idle'
  | 'working'
  | 'tool_use'
  | 'reviewing'
  | 'authenticating'
  | 'initializing'
  | 'error'
  | 'unknown'

export interface ConversationState {
  conversationId: string
  agentState: AgentState
  /** Working directory the CLI reports. */
  cwd: string
  /** Model display name, e.g. "Gemini 4 Hydrogen (XHigh)". */
  model: string
  updatedAt: number
}

/** Pushed main -> renderer: the whole conversation, for typesetting. */
export interface LatexUpdate {
  /** Every turn of the current session, oldest first. */
  turns: ConversationTurn[]
  /** True while the last turn is still being appended to. */
  streaming: boolean
  /** Where the transcript came from, for troubleshooting. Empty until known. */
  transcriptPath: string
  /** What the CLI reports for this session, if the title hook has fired. */
  state: ConversationState | null
}

/**
 * One saved conversation, from `agy conversations list`.
 *
 * `title` is a short summary the CLI derives from the first prompt; it is empty
 * for a conversation that was never titled.
 */
export interface ConversationSummary {
  id: string
  title: string
  /** Epoch ms the conversation was last written. */
  modifiedAt: number
  /** Bytes on disk, or 0 when the listing did not report one. */
  sizeBytes: number
  /** 'active' while a CLI process still holds it. */
  status: string
}

/* ---------------------------------------------------------------- settings */

/** Execution modes `agy --mode` accepts. */
export type AgentMode = 'accept-edits' | 'auto' | 'plan' | ''

export const AGENT_MODES: Exclude<AgentMode, ''>[] = ['accept-edits', 'auto', 'plan']

/** Reasoning effort levels `agy --effort` accepts. */
export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | ''

export const EFFORT_LEVELS: Exclude<EffortLevel, ''>[] = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]

export interface Settings {
  /** Empty means auto-detect. */
  cliPath: string
  /** Working directory a new terminal starts in. Empty means the home dir. */
  defaultCwd: string
  /** Extra arguments passed to the CLI, e.g. "--model gemini-4-hydrogen-high". */
  extraArgs: string
  /** Execution mode passed as `--mode`. */
  agentMode: AgentMode
  /** Reasoning effort passed as `--effort`. */
  defaultEffort: EffortLevel
  /**
   * HTTP(S) proxy injected into the CLI's environment.
   *
   * `agy.exe` is a Go program: it reads HTTP_PROXY/HTTPS_PROXY and ignores the
   * Windows system proxy entirely. Empty means "inherit the environment".
   */
  proxyUrl: string
  theme: 'light' | 'dark' | 'system'
  fontSize: number
  fontFamily: string
  scrollback: number
  /**
   * Install the `title` hook so the panel can follow the conversation.
   * Off means the panel only sees sessions it can find by directory mtime.
   */
  followConversations: boolean
  /** Width of the maths panel in pixels, or 0 for the default share. */
  mathPanelWidth: number
}

export const DEFAULT_SETTINGS: Settings = {
  cliPath: '',
  defaultCwd: '',
  extraArgs: '',
  agentMode: '',
  defaultEffort: 'xhigh',
  proxyUrl: '',
  theme: 'dark',
  fontSize: 14,
  fontFamily: 'Cascadia Mono, Consolas, Menlo, monospace',
  scrollback: 5000,
  followConversations: true,
  mathPanelWidth: 0,
}

/* ------------------------------------------------------------------- misc */

export interface CliDetection {
  available: boolean
  path?: string
  version?: string
  searched: string[]
  error?: string
}

/* ---------------------------------------------------------------- api shape */

export interface StudioApi {
  cli: {
    detect(): Promise<CliDetection>
    browse(): Promise<string | null>
    browseDir(): Promise<string | null>
    /** `agy models`, for the model picker. */
    models(): Promise<string[]>
  }
  conversations: {
    /** Every saved conversation, newest first. */
    list(): Promise<ConversationSummary[]>
  }
  terminal: {
    create(opts: CreateTerminalOptions): Promise<TerminalInfo>
    write(id: string, data: string): Promise<void>
    resize(id: string, cols: number, rows: number): Promise<void>
    kill(id: string): Promise<void>
    list(): Promise<TerminalInfo[]>
    /** Re-read the session's whole transcript and push it again. */
    reloadLatex(id: string): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  system: {
    openExternal(url: string): Promise<void>
    copyText(text: string): Promise<void>
  }
  events: {
    onTerminal(cb: (envelope: { id: string; event: TerminalEvent }) => void): () => void
    onLatex(cb: (envelope: { id: string; update: LatexUpdate }) => void): () => void
    onMenuCommand(cb: (command: string) => void): () => void
    onSettingsChange(cb: (message: string) => void): () => void
  }
}
