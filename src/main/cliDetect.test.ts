import { describe, expect, it } from 'vitest'
import { parseConversationList, parseLocalTimestamp, parseSize } from './cliDetect'

/** The header and two rows, copied from a real `agy conversations list`. */
const SAMPLE = [
  'Saved conversations: 2 (total 17.0 MB)',
  '',
  'ID                                    SIZE      MODIFIED          STATUS  TITLE',
  'd5a780b0-b998-4456-9119-b470b45ffc83  15.6 MB   2026-12-07 22:00  idle    论文',
  '907f9cca-55ee-4e98-82bc-fde8fd4fdf5f  1.3 MB    2026-12-07 22:18  active  Greeting and Conversation Start',
  '',
].join('\n')

describe('parseConversationList', () => {
  it('reads every column of a row', () => {
    const list = parseConversationList(SAMPLE)
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      id: 'd5a780b0-b998-4456-9119-b470b45ffc83',
      title: '论文',
      status: 'idle',
      sizeBytes: Math.round(15.6 * 1024 * 1024),
    })
    expect(list[1]).toMatchObject({
      id: '907f9cca-55ee-4e98-82bc-fde8fd4fdf5f',
      title: 'Greeting and Conversation Start',
      status: 'active',
    })
  })

  it('keeps a title that contains single spaces', () => {
    expect(parseConversationList(SAMPLE)[1]!.title).toBe('Greeting and Conversation Start')
  })

  it('ignores the summary line and the header', () => {
    expect(parseConversationList(SAMPLE).map((c) => c.id)).not.toContain('ID')
  })

  it('returns nothing for output with no rows', () => {
    expect(parseConversationList('Saved conversations: 0 (total 0 B)\n')).toEqual([])
  })

  it('does not assume a trailing title', () => {
    const line =
      'd5a780b0-b998-4456-9119-b470b45ffc83  15.6 MB   2026-12-07 22:00  idle'
    expect(parseConversationList(line)[0]?.title).toBe('')
  })
})

describe('parseLocalTimestamp', () => {
  it('reads the stamp as local time, not UTC', () => {
    const at = parseLocalTimestamp('2026-12-07 22:00')
    const d = new Date(at)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(11)
    expect(d.getDate()).toBe(7)
    expect(d.getHours()).toBe(22)
    expect(d.getMinutes()).toBe(0)
  })

  it('accepts an ISO separator and seconds', () => {
    expect(parseLocalTimestamp('2026-12-07T22:00:30')).toBe(
      parseLocalTimestamp('2026-12-07 22:00') + 30_000,
    )
  })

  it('returns 0 for text that is not a timestamp', () => {
    expect(parseLocalTimestamp('yesterday')).toBe(0)
  })
})

describe('parseSize', () => {
  it('converts the suffixes the listing prints', () => {
    expect(parseSize('480.0 KB')).toBe(491520)
    expect(parseSize('1.3 MB')).toBe(Math.round(1.3 * 1024 * 1024))
    expect(parseSize('15.6 MB')).toBe(Math.round(15.6 * 1024 * 1024))
    expect(parseSize('512 B')).toBe(512)
  })

  it('returns 0 for an unknown shape', () => {
    expect(parseSize('big')).toBe(0)
  })
})
