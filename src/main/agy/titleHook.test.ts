import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { installTitleHook, stateFileName, titleSettingsBlock } from './titleHook'

describe('installTitleHook', () => {
  it('writes a .cmd and a .js with the expected shape', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hook-'))
    const cmd = installTitleHook(dir)
    expect(cmd.endsWith('title.cmd')).toBe(true)
    const cmdText = fs.readFileSync(cmd, 'utf8')
    expect(cmdText).toMatch(/^@echo off/)
    expect(cmdText).toContain('node "%~dp0title.js"')
    const js = fs.readFileSync(path.join(dir, 'title.js'), 'utf8')
    // The hook must be ASCII: it travels through cmd.exe.
    // eslint-disable-next-line no-control-regex
    expect(/^[\x00-\x7F]*$/.test(js)).toBe(true)
    // It appends one JSON line per payload and prints a short title.
    expect(js).toContain('appendFileSync')
    expect(js).toContain('process.stdout.write')
  })

  it('names state files per terminal instance', () => {
    expect(stateFileName('abc')).toBe('state-abc.jsonl')
  })

  it('produces the --settings block the CLI expects', () => {
    expect(titleSettingsBlock('C:\\h\\title.cmd')).toEqual({
      title: { type: 'command', command: 'C:\\h\\title.cmd', enabled: true },
    })
  })
})
