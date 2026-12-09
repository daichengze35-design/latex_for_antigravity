import { describe, expect, it } from 'vitest'
import { filterConversations, formatSize, formatWhen } from './ConversationPicker'
import type { ConversationSummary } from '@shared/types'

function convo(patch: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: 'd5a780b0-b998-4456-9119-b470b45ffc83',
    title: '论文',
    modifiedAt: 0,
    sizeBytes: 0,
    status: 'idle',
    ...patch,
  }
}

describe('formatSize', () => {
  it('rounds bytes and prints one decimal from KB up', () => {
    expect(formatSize(512)).toBe('512 B')
    expect(formatSize(491520)).toBe('480 KB')
    expect(formatSize(Math.round(15.6 * 1024 * 1024))).toBe('15.6 MB')
  })

  it('prints nothing for an unknown size', () => {
    expect(formatSize(0)).toBe('')
  })
})

describe('formatWhen', () => {
  const now = new Date(2026, 11, 7, 22, 0).getTime()

  it('prints minutes, hours and days within a week', () => {
    expect(formatWhen(now - 2 * 60_000, now)).toBe('2m')
    expect(formatWhen(now - 3 * 3_600_000, now)).toBe('3h')
    expect(formatWhen(now - 5 * 86_400_000, now)).toBe('5d')
  })

  it('prints now for anything under a minute, and for a clock that runs ahead', () => {
    expect(formatWhen(now - 5_000, now)).toBe('now')
    expect(formatWhen(now + 5_000, now)).toBe('now')
  })

  it('prints a date beyond a week', () => {
    expect(formatWhen(new Date(2026, 10, 3, 12, 0).getTime(), now)).toBe('2026-11-03')
  })

  it('prints nothing when there is no timestamp', () => {
    expect(formatWhen(0, now)).toBe('')
  })
})

describe('filterConversations', () => {
  const list = [
    convo(),
    convo({ id: '907f9cca-55ee-4e98-82bc-fde8fd4fdf5f', title: 'Greeting and Start' }),
  ]

  it('returns everything for an empty or blank query', () => {
    expect(filterConversations(list, '')).toHaveLength(2)
    expect(filterConversations(list, '   ')).toHaveLength(2)
  })

  it('matches a title case-insensitively', () => {
    expect(filterConversations(list, 'greeting')).toHaveLength(1)
    expect(filterConversations(list, '论文')).toHaveLength(1)
  })

  it('matches an id by prefix only', () => {
    expect(filterConversations(list, '907f')).toHaveLength(1)
    expect(filterConversations(list, '4fdf5f')).toHaveLength(0)
  })
})
