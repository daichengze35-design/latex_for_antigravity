import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { mergeSettings, readUserSettings, userSettingsPath } from './sessionSettings'

describe('mergeSettings', () => {
  it('overrides a scalar and keeps unrelated keys', () => {
    const merged = mergeSettings(
      { model: 'Gemini 4 Hydrogen (XHigh)', trustedWorkspaces: ['C:\\Users\\Dahr'] },
      { title: { type: 'command', command: 'x' } },
    )
    expect(merged.model).toBe('Gemini 4 Hydrogen (XHigh)')
    expect(merged.trustedWorkspaces).toEqual(['C:\\Users\\Dahr'])
    expect(merged.title).toEqual({ type: 'command', command: 'x' })
  })

  it('merges nested objects key by key', () => {
    const merged = mergeSettings(
      { title: { type: 'command', enabled: false, command: 'old' } },
      { title: { command: 'new' } },
    )
    expect(merged.title).toEqual({ type: 'command', enabled: false, command: 'new' })
  })

  it('replaces arrays rather than concatenating them', () => {
    const merged = mergeSettings({ trustedWorkspaces: ['a', 'b'] }, { trustedWorkspaces: ['c'] })
    expect(merged.trustedWorkspaces).toEqual(['c'])
  })

  it('does not mutate either input', () => {
    const base = { title: { command: 'old' } }
    const overlay = { title: { command: 'new' } }
    mergeSettings(base, overlay)
    expect(base.title.command).toBe('old')
    expect(overlay.title.command).toBe('new')
  })
})

describe('userSettingsPath', () => {
  it('points at the CLI settings file under the home directory', () => {
    expect(userSettingsPath('C:\\Users\\someone')).toBe(
      path.join('C:\\Users\\someone', '.gemini', 'antigravity-cli', 'settings.json'),
    )
  })
})

describe('readUserSettings', () => {
  it('returns an empty object when the file is missing', () => {
    expect(readUserSettings('C:\\definitely\\not\\a\\home')).toEqual({})
  })
})
