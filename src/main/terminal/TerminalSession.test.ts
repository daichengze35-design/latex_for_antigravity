import { describe, expect, it } from 'vitest'
import { TerminalSession } from './TerminalSession'

describe('TerminalSession.buildEnv', () => {
  const base = {
    PATH: 'C:\\bin',
    HOME: 'C:\\Users\\test',
    GEMINI_API_KEY: 'secret',
    CI: 'true',
    CONTINUOUS_INTEGRATION: '1',
    ELECTRON_RUN_AS_NODE: '1',
  }

  it('declares a terminal so the CLI chooses its interactive UI', () => {
    const env = TerminalSession.buildEnv(base)
    expect(env.TERM).toBe('xterm-256color')
    expect(env.COLORTERM).toBe('truecolor')
  })

  it('overrides an inherited TERM rather than trusting it', () => {
    const env = TerminalSession.buildEnv({ ...base, TERM: 'dumb' })
    expect(env.TERM).toBe('xterm-256color')
  })

  it('drops CI markers, which would suppress colour and interactivity', () => {
    const env = TerminalSession.buildEnv(base)
    expect(env.CI).toBeUndefined()
    expect(env.CONTINUOUS_INTEGRATION).toBeUndefined()
  })

  it('drops ELECTRON_RUN_AS_NODE so a relaunched Electron is not plain Node', () => {
    expect(TerminalSession.buildEnv(base).ELECTRON_RUN_AS_NODE).toBeUndefined()
  })

  it('keeps credentials', () => {
    expect(TerminalSession.buildEnv(base).GEMINI_API_KEY).toBe('secret')
  })

  it('injects a proxy in both spellings when configured', () => {
    const env = TerminalSession.buildEnv(base, { proxyUrl: 'http://127.0.0.1:10808' })
    expect(env.HTTP_PROXY).toBe('http://127.0.0.1:10808')
    expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:10808')
    expect(env.http_proxy).toBe('http://127.0.0.1:10808')
    expect(env.https_proxy).toBe('http://127.0.0.1:10808')
  })

  it('leaves the environment alone when no proxy is configured', () => {
    const env = TerminalSession.buildEnv({ ...base, HTTP_PROXY: 'from-system' })
    expect(env.HTTP_PROXY).toBe('from-system')
  })

  it('passes the hook state file through the environment', () => {
    const env = TerminalSession.buildEnv(base, { stateFile: 'C:\\state.jsonl' })
    expect(env.AGY_STUDIO_STATE_FILE).toBe('C:\\state.jsonl')
  })
})

describe('TerminalSession.buildArgs', () => {
  it('passes --settings only when a file is supplied', () => {
    expect(TerminalSession.buildArgs({}, {})).toEqual([])
    expect(TerminalSession.buildArgs({}, { sessionSettingsFile: 'C:\\s.json' })).toEqual([
      '--settings',
      'C:\\s.json',
    ])
  })

  it('passes --continue when continuing the last conversation', () => {
    const args = TerminalSession.buildArgs({ continueLast: true }, {})
    expect(args).toEqual(['--continue'])
  })

  it('prefers an explicit id over --continue', () => {
    const args = TerminalSession.buildArgs({ continueLast: true, resumeConversationId: 'abc' }, {})
    expect(args).toEqual(['--conversation', 'abc'])
  })

  it('passes --conversation when resuming', () => {
    expect(TerminalSession.buildArgs({ resumeConversationId: 'abc' }, {})).toEqual([
      '--conversation',
      'abc',
    ])
  })
})
