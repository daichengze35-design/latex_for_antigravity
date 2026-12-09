import { describe, expect, it } from 'vitest'
import { unwrapUserRequest, recordKey, TranscriptAccumulator } from './transcriptParse'

describe('unwrapUserRequest', () => {
  it('takes the inside of USER_REQUEST and drops the metadata', () => {
    const content =
      '<USER_REQUEST>\nRun the tests\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-07T21:16:32+08:00.\n</ADDITIONAL_METADATA>\n<USER_SETTINGS_CHANGE>\nThe user changed setting `Model Selection`.\n</USER_SETTINGS_CHANGE>'
    expect(unwrapUserRequest(content)).toBe('Run the tests')
  })

  it('keeps inner newlines and code fences', () => {
    const content = '<USER_REQUEST>\nfirst\n```\ncode\n```\n</USER_REQUEST>'
    expect(unwrapUserRequest(content)).toBe('first\n```\ncode\n```')
  })

  it('falls back to the whole content when there is no wrapper', () => {
    expect(unwrapUserRequest('plain prompt')).toBe('plain prompt')
  })
})

describe('recordKey', () => {
  it('is unique per type, step and timestamp', () => {
    const a = recordKey({ type: 'USER_INPUT', step_index: 0, created_at: 't' })
    const b = recordKey({ type: 'USER_INPUT', step_index: 1, created_at: 't' })
    expect(a).not.toBe(b)
  })
})

function acc(): TranscriptAccumulator {
  return new TranscriptAccumulator()
}

describe('TranscriptAccumulator', () => {
  it('keeps a prompt and its answer', () => {
    const a = acc()
    a.push({ type: 'USER_INPUT', step_index: 0, created_at: '2026-12-07T13:27:07Z', content: '<USER_REQUEST>\nhi\n</USER_REQUEST>' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-07T13:27:08Z', content: 'hello' })
    const { turns } = a.snapshot(0)
    expect(turns).toEqual([
      { role: 'user', text: 'hi', at: Date.parse('2026-12-07T13:27:07Z') },
      { role: 'assistant', text: 'hello', at: Date.parse('2026-12-07T13:27:08Z') },
    ])
  })

  it('drops tool output (GENERIC) and working steps (tool_calls)', () => {
    const a = acc()
    a.push({ type: 'USER_INPUT', step_index: 0, content: '<USER_REQUEST>\nrun echo hi\n</USER_REQUEST>' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 1, tool_calls: [{ name: 'run_command' }] })
    a.push({ type: 'GENERIC', step_index: 2, content: 'Command output:\nhi' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 3, content: 'done' })
    const { turns } = a.snapshot(0)
    expect(turns).toEqual([
      { role: 'user', text: 'run echo hi', at: expect.any(Number) },
      { role: 'assistant', text: 'done', at: expect.any(Number) },
    ])
  })

  it('replaces commentary with the final answer rather than appending', () => {
    const a = acc()
    a.push({ type: 'USER_INPUT', step_index: 0, content: '<USER_REQUEST>\nq\n</USER_REQUEST>' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 1, content: 'Let me look at that file.' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 2, tool_calls: [{ name: 'view_file' }] })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 3, content: 'The answer is 42.' })
    const { turns } = a.snapshot(0)
    expect(turns[1]?.text).toBe('The answer is 42.')
  })

  it('leaves no empty assistant turn when a turn is interrupted mid-tool', () => {
    const a = acc()
    a.push({ type: 'USER_INPUT', step_index: 0, content: '<USER_REQUEST>\nq\n</USER_REQUEST>' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 1, content: 'Working on it.' })
    a.push({ type: 'PLANNER_RESPONSE', step_index: 2, tool_calls: [{ name: 'run_command' }] })
    const { turns } = a.snapshot(0)
    expect(turns).toHaveLength(1)
    expect(turns[0]?.role).toBe('user')
  })

  it('ignores duplicate records', () => {
    const a = acc()
    const record = { type: 'PLANNER_RESPONSE', step_index: 1, created_at: 't', content: 'once' }
    a.push(record)
    a.push(record)
    expect(a.snapshot(0).turns).toHaveLength(1)
  })

  it('marks streaming within the window', () => {
    const a = acc()
    a.push({ type: 'PLANNER_RESPONSE', step_index: 1, content: 'x' })
    expect(a.snapshot(1500).streaming).toBe(true)
    expect(a.snapshot(0).streaming).toBe(false)
  })

  it('skips a prompt that is nothing but metadata', () => {
    const a = acc()
    a.push({ type: 'USER_INPUT', step_index: 0, content: '<USER_REQUEST>\n  \n</USER_REQUEST>' })
    expect(a.snapshot(0).turns).toHaveLength(0)
  })

  it('reports no change for an unknown record type', () => {
    const a = acc()
    expect(a.push({ type: 'THINKING', step_index: 0, content: 'hmm' })).toBe(false)
  })
})
