import { useCallback, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import type { LatexUpdate } from '@shared/types'
import { closeOpenBlocks, convertLatexDelimiters, promptBlock } from '../lib/latexText'

/**
 * KaTeX options.
 *
 * `throwOnError: false` degrades a malformed formula to its source in a
 * `.katex-error` span rather than aborting the render. `trust: false` blocks
 * commands that could inject classes or URLs, and `maxExpand` caps macro
 * expansion so a pathological definition cannot hang the renderer.
 */
const KATEX_OPTIONS = {
  throwOnError: false,
  strict: 'ignore' as const,
  trust: false,
  maxExpand: 1000,
  maxSize: 50,
}

/**
 * The conversation as one Markdown document: every turn in order, prompts
 * prefixed, replies as written.
 */
export function conversationMarkdown(turns: LatexUpdate['turns']): string {
  return turns
    .map((turn) => (turn.role === 'user' ? promptBlock(turn.text) : turn.text))
    .join('\n\n')
}

/** Width limits, in CSS pixels. */
const MIN_WIDTH = 320
const MAX_WIDTH = 720
/** What the terminal keeps for itself, whatever the panel asks for. */
const MIN_TERMINAL = 320

export function panelWidthLimit(viewport: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, viewport - MIN_TERMINAL))
}

export function clampPanelWidth(width: number, viewport: number): number {
  return Math.max(MIN_WIDTH, Math.min(panelWidthLimit(viewport), Math.round(width)))
}

const STATE_LABEL: Record<string, string> = {
  idle: 'idle',
  working: 'generating',
  tool_use: 'using a tool',
  reviewing: 'reviewing',
  authenticating: 'signing in',
  initializing: 'starting',
  error: 'error',
}

export function MathPanel({
  update,
  width,
  onResize,
  onResizeEnd,
  onClose,
}: {
  update: LatexUpdate | null
  /** Pixels, or 0 to take the default share of the window. */
  width: number
  onResize(width: number): void
  onResizeEnd(width: number): void
  onClose(): void
}) {
  const [copied, setCopied] = useState(false)

  const turns = useMemo(() => update?.turns ?? [], [update?.turns])
  // `source` is what the conversation actually says; `markdown` is that, made
  // safe to render. Copying gives the source.
  const source = useMemo(() => conversationMarkdown(turns), [turns])
  const markdown = useMemo(() => closeOpenBlocks(convertLatexDelimiters(source)), [source])

  const copy = useCallback(async () => {
    if (!source) return
    try {
      await window.api.system.copyText(source)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      /* clipboard unavailable */
    }
  }, [source])

  const components = useMemo(
    () => ({
      // Links open in the system browser; the window must never navigate away.
      a({ href, children }: { href?: string; children?: React.ReactNode }) {
        return (
          <a
            href={href}
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault()
              if (href) void window.api.system.openExternal(href)
            }}
          >
            {children}
          </a>
        )
      },
      pre({ children }: { children?: React.ReactNode }) {
        return <pre className="math-pre">{children}</pre>
      },
    }),
    [],
  )

  /*
   * Dragging the panel's left edge. The pointer is captured for the duration,
   * because the drag leaves the five-pixel handle immediately. The width is
   * measured from the panel's own right edge rather than from the window.
   */
  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const handle = event.currentTarget
      const panel = handle.parentElement
      if (!panel || event.button !== 0) return
      event.preventDefault()
      handle.setPointerCapture(event.pointerId)

      let asked = width
      const move = (e: PointerEvent): void => {
        const edge = panel.getBoundingClientRect().right
        asked = clampPanelWidth(edge - e.clientX, window.innerWidth)
        onResize(asked)
      }
      const end = (e: PointerEvent): void => {
        handle.releasePointerCapture(e.pointerId)
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', end)
        handle.removeEventListener('pointercancel', end)
        onResizeEnd(asked)
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', end)
      handle.addEventListener('pointercancel', end)
    },
    [width, onResize, onResizeEnd],
  )

  const state = update?.state ?? null
  const live = update?.streaming && state && state.agentState !== 'idle'

  return (
    <aside
      className="math-panel"
      aria-label="Typeset conversation"
      style={width ? { width: `${width}px` } : undefined}
    >
      <div
        className="math-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize formulas panel"
        onPointerDown={startResize}
      />

      {/* Status, copy and close ride above the content: the panel's own foot
          sat at the bottom of a long scroll and was only reachable after
          scrolling to the end. */}
      <header className="math-foot">
        <span className="math-state">
          {state ? (STATE_LABEL[state.agentState] ?? state.agentState) : 'no session'}
          {live && <span className="math-live" aria-label="updating" />}
        </span>
        <span className="math-actions">
          <button
            type="button"
            className="btn-ghost math-btn"
            onClick={() => void copy()}
            disabled={!source}
          >
            {copied ? 'copied' : 'copy'}
          </button>
          <button
            type="button"
            className="btn-ghost math-btn"
            onClick={onClose}
            aria-label="Hide panel"
          >
            ✕
          </button>
        </span>
      </header>

      <div className="math-body">
        {turns.length === 0 ? (
          <p className="math-empty">
            This session's conversation appears here with its Markdown and formulas typeset.
          </p>
        ) : (
          <div className="math-content">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
              components={components}
            >
              {markdown}
            </ReactMarkdown>
          </div>
        )}
      </div>

    </aside>
  )
}
