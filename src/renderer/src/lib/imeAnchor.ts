/**
 * IME composition anchoring.
 *
 * xterm places in-progress composition — the pinyin you are typing, before you
 * pick a candidate — at the terminal's cursor cell. Antigravity paints its own
 * caret and parks the real cursor in the last cell of the screen, so composing
 * text would appear in the bottom-right corner instead of the prompt box. A real
 * terminal behaves the same way, but it is a poor experience and much worse for
 * anyone typing Chinese or Japanese.
 *
 * Three things are worth knowing, because each cost a debugging round in the
 * reference project:
 *
 *  - Move the textarea, not the composition view. What the OS draws follows the
 *    caret of the focused element, which is xterm's hidden helper textarea —
 *    and xterm positions that textarea from the composition view's box, reading
 *    it immediately after setting it to the cursor. So moving the view alone
 *    changes nothing visible.
 *  - Measure the cell from the rendered screen, not the textarea. Reading
 *    `textarea.left / cursorX` gives our own value back after the first move,
 *    and the column shrinks on every update.
 *  - Find the input row by its rules, not just its glyph. Ordinary output can
 *    start with the same `>` — a quoted line, a diff — so a rules-framed row
 *    wins, with the lowest glyph row as a fallback.
 */
import type { Terminal } from '@xterm/xterm'

/** Antigravity frames its prompt box with horizontal rules. */
const RULE = /^[\s─━═╌╍┄┅]{8,}$/

/** A row that starts with the prompt glyph. */
const GLYPH = /^\s*[>›❯»]\s?/

/**
 * The screen row Antigravity is drawing its input box on, or null when the
 * cursor is already there.
 */
export function findPromptRow(rows: string[], cursorRow: number): number | null {
  // The cursor is already on a glyph row: xterm's own placement is inside the
  // input box, and moving it would be wrong.
  if (GLYPH.test(rows[cursorRow] ?? '')) return null

  let framed: number | null = null
  for (let row = 0; row < rows.length; row += 1) {
    if (!RULE.test(rows[row] ?? '')) continue
    const next = row + 1
    if (next < rows.length && GLYPH.test(rows[next] ?? '')) {
      framed = next
      break
    }
  }
  if (framed !== null) return framed

  // Fallback: the lowest glyph row. Antigravity draws its prompt below output.
  for (let row = rows.length - 1; row >= 0; row -= 1) {
    if (GLYPH.test(rows[row] ?? '')) return row
  }
  return null
}

export interface CellGeometry {
  cellWidth: number
  cellHeight: number
  /** Offset of the screen element from the terminal host's origin. */
  left: number
  top: number
}

/**
 * Moves xterm's hidden textarea (and the composition view) onto the prompt row.
 *
 * `screenRect` is the bounding rect of `.xterm-screen`; `hostRect` the one of
 * the element the textarea is positioned against. Both are read from the DOM so
 * nothing here depends on the textarea's own style.
 */
export function anchorIme(
  term: Terminal,
  screenRect: DOMRect,
  hostRect: DOMRect,
  textarea: HTMLElement,
  view: HTMLElement,
): void {
  const buffer = term.buffer.active
  const rows: string[] = []
  for (let i = 0; i < term.rows; i += 1) {
    rows.push(buffer.getLine(buffer.viewportY + i)?.translateToString(true) ?? '')
  }
  const target = findPromptRow(rows, buffer.cursorY)
  if (target === null) return

  const cellWidth = screenRect.width / Math.max(1, term.cols)
  const cellHeight = screenRect.height / Math.max(1, term.rows)
  const x = screenRect.left - hostRect.left + 2 * cellWidth
  const y = screenRect.top - hostRect.top + target * cellHeight

  for (const el of [textarea, view]) {
    el.style.position = 'absolute'
    el.style.left = `${x}px`
    el.style.top = `${y}px`
  }
  textarea.style.width = `${Math.max(1, cellWidth)}px`
  textarea.style.height = `${Math.max(1, cellHeight)}px`
}
