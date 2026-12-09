import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ConversationSummary } from '@shared/types'

interface Props {
  onOpen(id: string): void
  onClose(): void
}

/** `15.6 MB`, `480 KB` — the size column from the CLI's own listing. */
export function formatSize(bytes: number): string {
  if (bytes <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/**
 * `2m`, `3h`, `5d`, and a date once it is older than a week.
 *
 * Relative time is what the picker is for: which of two conversations with the
 * same title was the recent one, and a date alone does not answer that quickly.
 */
export function formatWhen(at: number, now = Date.now()): string {
  if (!at) return ''
  const diff = now - at
  if (diff < 0) return 'now'
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return 'now'
  if (diff < hour) return `${Math.floor(diff / minute)}m`
  if (diff < day) return `${Math.floor(diff / hour)}h`
  if (diff < 7 * day) return `${Math.floor(diff / day)}d`
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

/** Case-insensitive match on title or id prefix. */
export function filterConversations(
  list: ConversationSummary[],
  query: string,
): ConversationSummary[] {
  const q = query.trim().toLowerCase()
  if (!q) return list
  return list.filter(
    (c) => c.title.toLowerCase().includes(q) || c.id.toLowerCase().startsWith(q),
  )
}

export function ConversationPicker({ onOpen, onClose }: Props) {
  const [list, setList] = useState<ConversationSummary[] | null>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.api.conversations.list().then(setList)
  }, [])

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const shown = useMemo(
    () => filterConversations(list ?? [], query),
    [list, query],
  )

  // Keep the highlight inside the list as the filter narrows it.
  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(0, shown.length - 1)))
  }, [shown.length])

  const choose = useCallback(
    (id: string) => {
      onOpen(id)
      onClose()
    },
    [onOpen, onClose],
  )

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(shown.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const pick = shown[active]
      if (pick) choose(pick.id)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal picker" role="dialog" aria-label="Open conversation" aria-modal="true">
        <div className="modal-head">
          <input
            ref={inputRef}
            className="input picker-search"
            value={query}
            placeholder="Search conversations"
            aria-label="Search conversations"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body picker-body" onKeyDown={onKeyDown}>
          {list === null ? (
            <p className="field-help">Reading the conversation list…</p>
          ) : shown.length === 0 ? (
            <p className="field-help">
              {list.length === 0 ? 'No saved conversations.' : 'Nothing matches.'}
            </p>
          ) : (
            <ul className="picker-list">
              {shown.map((c, index) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`picker-row${index === active ? ' on' : ''}`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(c.id)}
                  >
                    <span className="picker-title">{c.title || '(untitled)'}</span>
                    <span className="picker-meta">
                      {c.status === 'active' && <span className="picker-live">active</span>}
                      <span>{formatWhen(c.modifiedAt)}</span>
                      <span>{formatSize(c.sizeBytes)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
