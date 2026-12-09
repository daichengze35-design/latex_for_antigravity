import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describeChange, diffSettings, isEmptyChange, SettingsGuard } from './settingsGuard'

describe('diffSettings', () => {
  it('reports no change for identical objects', () => {
    const change = diffSettings({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 2 } })
    expect(isEmptyChange(change)).toBe(true)
  })

  it('separates added, removed and changed keys', () => {
    const change = diffSettings(
      { keep: 1, drop: 2, edit: 'x' },
      { keep: 1, edit: 'y', fresh: 3 },
    )
    expect(change).toEqual({ added: ['fresh'], removed: ['drop'], changed: ['edit'] })
  })

  it('treats a nested edit as one changed key', () => {
    const change = diffSettings({ title: { enabled: true } }, { title: { enabled: false } })
    expect(change.changed).toEqual(['title'])
  })

  it('reports creation from nothing as fully added', () => {
    expect(diffSettings(null, { a: 1 }).added).toEqual(['a'])
  })
})

describe('describeChange', () => {
  it('reads like a sentence fragment', () => {
    expect(describeChange({ added: ['statusLine'], removed: [], changed: ['title'] })).toBe(
      'added statusLine; changed title',
    )
  })
})

describe('SettingsGuard', () => {
  function withFile(initial: string | null): { file: string; write: (text: string) => void } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-guard-'))
    const file = path.join(dir, 'settings.json')
    if (initial !== null) fs.writeFileSync(file, initial)
    return { file, write: (text: string) => fs.writeFileSync(file, text) }
  }

  it('ignores a reformat that keeps the same keys', () => {
    const { file, write } = withFile('{"a":1}')
    const seen: unknown[] = []
    const guard = new SettingsGuard(file, (change) => seen.push(change))
    guard.capture()
    write('{\n  "a": 1\n}\n')
    guard.check()
    expect(seen).toHaveLength(0)
  })

  it('reports a semantic change once', () => {
    const { file, write } = withFile('{"a":1}')
    const seen: string[] = []
    const guard = new SettingsGuard(file, (change) => seen.push(describeChange(change)))
    guard.capture()
    write('{"a":1,"statusLine":{"enabled":false}}')
    guard.check()
    guard.check()
    expect(seen).toEqual(['added statusLine'])
  })

  it('notices the file being created', () => {
    const { file, write } = withFile(null)
    const seen: string[] = []
    const guard = new SettingsGuard(file, (change) => seen.push(describeChange(change)))
    guard.capture()
    write('{"a":1}')
    guard.check()
    expect(seen).toEqual(['added a'])
  })
})
