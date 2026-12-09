import { useCallback, useEffect, useRef, type MutableRefObject } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { anchorIme } from '../lib/imeAnchor'

/** Dark palette: a true black background so the window looks like a console. */
const DARK_THEME = {
  background: '#000000',
  foreground: '#d6d6d6',
  cursor: '#8ab4f8',
  cursorAccent: '#000000',
  selectionBackground: 'rgba(138, 180, 248, 0.30)',
  black: '#1c1c1c',
  red: '#ff7b72',
  green: '#7ec699',
  yellow: '#e6b450',
  blue: '#7cc7ff',
  magenta: '#c4a7ff',
  cyan: '#7fdbca',
  white: '#d6d6d6',
  brightBlack: '#5c5c5c',
  brightRed: '#ffa198',
  brightGreen: '#a3d977',
  brightYellow: '#ffd479',
  brightBlue: '#a5d8ff',
  brightMagenta: '#dcc4ff',
  brightCyan: '#a0f0e0',
  brightWhite: '#ffffff',
}

const LIGHT_THEME = {
  background: '#ffffff',
  foreground: '#1f1f1f',
  cursor: '#1a73e8',
  cursorAccent: '#ffffff',
  selectionBackground: 'rgba(26, 115, 232, 0.20)',
  black: '#1f1f1f',
  red: '#b3261e',
  green: '#2e7d4f',
  yellow: '#8a6100',
  blue: '#005f87',
  magenta: '#6a3ea1',
  cyan: '#00695c',
  white: '#5f5f5f',
  brightBlack: '#6b6b6b',
  brightRed: '#c62828',
  brightGreen: '#2e7d32',
  brightYellow: '#9a6a00',
  brightBlue: '#0277bd',
  brightMagenta: '#7b1fa2',
  brightCyan: '#00838f',
  brightWhite: '#000000',
}

interface Props {
  terminalId: string | null
  theme: 'light' | 'dark'
  fontSize: number
  fontFamily: string
  scrollback: number
  onResize(cols: number, rows: number): void
  /** Filled with the live terminal so the host can read its selection. */
  instanceRef?: MutableRefObject<{ getSelection(): string } | null>
}

export function TerminalView({
  terminalId,
  theme,
  fontSize,
  fontFamily,
  scrollback,
  onResize,
  instanceRef,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const onResizeRef = useRef(onResize)
  onResizeRef.current = onResize

  const fit = useCallback(() => {
    const term = termRef.current
    const fitAddon = fitRef.current
    const host = hostRef.current
    if (!term || !fitAddon || !host) return
    if (host.clientWidth < 8 || host.clientHeight < 8) return
    try {
      fitAddon.fit()
      // Focusing xterm's hidden textarea makes the browser scroll the nearest
      // scrollable ancestor. The stylesheet keeps this box unscrollable, and
      // this is the backstop for anything that slips through.
      host.scrollLeft = 0
      host.scrollTop = 0
      onResizeRef.current(term.cols, term.rows)
    } catch {
      /* the host is mid-layout */
    }
  }, [])

  // Build the terminal once; option changes are applied separately below so a
  // settings tweak never tears down the screen buffer.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const term = new Terminal({
      fontFamily,
      fontSize,
      // 1.0, not a comfortable 1.2: a real terminal has no extra leading, and
      // any padding shows up as seams through artwork drawn with block glyphs.
      lineHeight: 1.0,
      letterSpacing: 0,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback,
      convertEol: false,
      macOptionIsMeta: true,
      theme: theme === 'dark' ? DARK_THEME : LIGHT_THEME,
    })
    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)

    /*
     * WebGL, for one reason: xterm draws block-element and box-drawing
     * characters procedurally only on a canvas-backed renderer. The DOM
     * renderer goes through the font, and ordinary monospace fonts leave a
     * sliver of side bearing on U+2588 and friends — visible as stripes through
     * Antigravity's own logo and progress spinner.
     */
    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
    } catch {
      /* no WebGL; the DOM renderer is a working fallback */
    }
    term.loadAddon(
      new WebLinksAddon((_event, uri) => {
        void window.api.system.openExternal(uri)
      }),
    )

    term.open(host)
    termRef.current = term
    fitRef.current = fitAddon
    if (instanceRef) instanceRef.current = term

    /*
     * The terminal takes the keyboard the moment it exists. xterm focuses its
     * helper textarea on open only when nothing else already has focus, and the
     * app in front of it is a window with buttons — so a session created while
     * a button was focused would come up deaf. `open` is the one moment this
     * is certainly right: the CLI has just been started and its prompt is on
     * the next line.
     */
    term.focus()

    /*
     * A press inside the terminal means "I want the terminal".
     *
     * xterm moves focus into its helper textarea only when it opens and when
     * the terminal itself is clicked. The pane also holds buttons — new, the
     * panel toggle, the conversation list, settings — and pressing one leaves
     * focus on the button, so the next arrow key or Enter reaches the button
     * instead of the CLI. With those buttons invisible until hover, that looks
     * like the terminal ignoring the keyboard. Re-focusing on any press on the
     * terminal surface removes the need to know about it.
     */
    const grabFocus = (event: Event): void => {
      const target = event.target
      // A press on one of the pane's own buttons is a press on the button.
      if (target instanceof HTMLElement && target.closest('button')) return
      termRef.current?.focus()
    }
    /*
     * The keyboard belongs to the CLI unless something else deliberately took
     * it. A press on a toolbar button fires before the button's focus gain, so
     * cancelling the press stops the button from ever holding focus; the button
     * still responds to the click itself.
     */
    const pane = host.closest('.terminal-pane')
    const keepKeyboard = (event: Event): void => {
      const target = event.target
      if (target instanceof HTMLElement && target.closest('.overlay-controls')) {
        event.preventDefault()
      }
    }
    pane?.addEventListener('mousedown', keepKeyboard, true)
    host.addEventListener('pointerdown', grabFocus)

    /*
     * Clipboard, following the terminal convention: Ctrl+Shift+C always copies,
     * plain Ctrl+C copies only when something is selected — otherwise it
     * reaches the CLI as an interrupt.
     */
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      if (!(event.ctrlKey || event.metaKey)) return true
      if (event.code !== 'KeyC') return true

      const selection = term.getSelection()
      if (!event.shiftKey && !selection) return true

      if (selection) {
        void window.api.system.copyText(selection)
        term.clearSelection()
      }
      return false
    })

    // Every keystroke and paste goes to the PTY untouched.
    const dataSub = term.onData((data) => {
      if (terminalId) void window.api.terminal.write(terminalId, data)
    })

    const onPaste = (e: ClipboardEvent): void => {
      const text = e.clipboardData?.getData('text')
      if (!text || !terminalId) return
      e.preventDefault()
      void window.api.terminal.write(terminalId, text)
    }
    host.addEventListener('paste', onPaste)

    const onWindowFocus = (): void => {
      const active = document.activeElement
      if (!active || active === document.body) term.focus()
    }
    window.addEventListener('focus', onWindowFocus)

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(fit)
    })
    observer.observe(host)
    requestAnimationFrame(fit)

    const onScroll = (): void => {
      if (host.scrollLeft !== 0) host.scrollLeft = 0
      if (host.scrollTop !== 0) host.scrollTop = 0
    }
    host.addEventListener('scroll', onScroll)

    /*
     * IME anchoring: xterm re-anchors both the composition view and the helper
     * textarea on every composition update, and the textarea is the one that
     * matters. The observers are detached around our own write so it does not
     * retrigger them.
     */
    const compositionView = host.querySelector<HTMLElement>('.composition-view')
    const textarea = host.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')
    const screenEl = host.querySelector<HTMLElement>('.xterm-screen')
    const watch: MutationObserverInit = { attributes: true, attributeFilter: ['style', 'class'] }
    let imeObserver: MutationObserver | null = null
    let reposition: (() => void) | null = null

    if (compositionView && textarea && screenEl) {
      const view = compositionView
      const attach = (): void => {
        imeObserver?.observe(view, watch)
        imeObserver?.observe(textarea, watch)
      }
      reposition = (): void => {
        const term = termRef.current
        if (!term || !view.classList.contains('active')) return
        imeObserver?.disconnect()
        anchorIme(
          term,
          screenEl.getBoundingClientRect(),
          host.getBoundingClientRect(),
          textarea,
          view,
        )
        attach()
      }
      imeObserver = new MutationObserver(() => reposition?.())
      attach()
      textarea.addEventListener('compositionstart', reposition)
    }

    return () => {
      host.removeEventListener('pointerdown', grabFocus)
      host.removeEventListener('paste', onPaste)
      host.removeEventListener('scroll', onScroll)
      if (textarea && reposition) textarea.removeEventListener('compositionstart', reposition)
      imeObserver?.disconnect()
      window.removeEventListener('focus', onWindowFocus)
      pane?.removeEventListener('mousedown', keepKeyboard, true)
      observer.disconnect()
      dataSub.dispose()
      term.dispose()
      termRef.current = null
      fitRef.current = null
      if (instanceRef) instanceRef.current = null
    }
    // Intentionally not re-running on font/theme changes — see below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminalId])

  // Apply appearance changes to the live terminal.
  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.fontSize = fontSize
    term.options.fontFamily = fontFamily
    term.options.scrollback = scrollback
    term.options.theme = theme === 'dark' ? DARK_THEME : LIGHT_THEME
    requestAnimationFrame(fit)
  }, [fontSize, fontFamily, scrollback, theme, fit])

  // Stream PTY output into the terminal.
  useEffect(() => {
    if (!terminalId) return
    const unsubscribe = window.api.events.onTerminal(({ id, event }) => {
      if (id !== terminalId) return
      const term = termRef.current
      if (!term) return
      if (event.kind === 'data') term.write(event.data)
      else if (event.kind === 'spawned') {
        term.reset()
        term.focus()
        requestAnimationFrame(fit)
      }
    })
    return unsubscribe
  }, [terminalId, fit])

  return <div className="terminal-host" ref={hostRef} />
}
