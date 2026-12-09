import { describe, expect, it } from 'vitest'
import { toConversationState } from './sessionState'

describe('toConversationState', () => {
  it('reads the fields the hook reports', () => {
    const state = toConversationState(
      {
        conversation_id: 'a21e36d5-d2d0-40e8-a2bf-1735fadb1980',
        agent_state: 'working',
        cwd: 'C:\\Users\\Dahr',
        model: { id: 'x', display_name: 'Gemini 4 Hydrogen (XHigh)', effort: 'xhigh' },
      },
      1234,
    )
    expect(state).toEqual({
      conversationId: 'a21e36d5-d2d0-40e8-a2bf-1735fadb1980',
      agentState: 'working',
      cwd: 'C:\\Users\\Dahr',
      model: 'Gemini 4 Hydrogen (XHigh)',
      updatedAt: 1234,
    })
  })

  it('returns null before a conversation exists', () => {
    expect(toConversationState({ conversation_id: '', agent_state: 'authenticating' }, 1)).toBeNull()
    expect(toConversationState({}, 1)).toBeNull()
  })

  it('maps an unknown state to "unknown" rather than dropping the record', () => {
    const state = toConversationState({ conversation_id: 'id', agent_state: 'teleporting' }, 1)
    expect(state?.agentState).toBe('unknown')
  })

  it('falls back to the model id when display_name is absent', () => {
    expect(toConversationState({ conversation_id: 'id', model: { id: 'flash' } }, 1)?.model).toBe(
      'flash',
    )
  })
})
