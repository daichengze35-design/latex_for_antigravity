/**
 * Main process entry: window lifecycle, security policy and wiring.
 */
import { app, BrowserWindow, nativeTheme, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { TerminalManager } from './terminal/TerminalManager'
import { detectCli } from './cliDetect'
import { buildSessionSettingsFile, registerIpc, pushLatex, pushTerminalEvent } from './ipc'
import { buildMenu } from './menu'
import { getSettings, runtimeDir } from './settings'
import { SettingsGuard, describeChange } from './agy/settingsGuard'
import { userSettingsPath } from './agy/sessionSettings'
import { PUSH } from '@shared/channels'

const DEV_URL = process.env.ELECTRON_RENDERER_URL

let mainWindow: BrowserWindow | null = null
let terminals: TerminalManager | null = null

/**
 * The window/taskbar icon. A packaged build takes it from the executable, which
 * electron-builder stamps from build/icon.png; in development it is loaded
 * directly (from out/main that is two levels up).
 */
function windowIcon(): string | undefined {
  if (app.isPackaged) return undefined
  const icon = path.join(__dirname, '../../build/icon.png')
  return fs.existsSync(icon) ? icon : undefined
}

function preloadPath(): string {
  return path.join(__dirname, '../preload/index.js')
}

/* --------------------------------------------------------------- security */

/**
 * Content-Security-Policy for the renderer.
 *
 * `'unsafe-inline'` is required for styles: xterm.js and KaTeX both build
 * inline styles. Scripts stay locked to the app's own bundle. The dev server
 * additionally needs its own origin and HMR websocket.
 */
function cspFor(isDevServer: boolean): string {
  const script = isDevServer ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self'"
  const connect = isDevServer ? "'self' ws: http://localhost:*" : "'self'"
  return [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

async function openExternalSafely(url: string): Promise<void> {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      await shell.openExternal(url)
    }
  } catch {
    /* not a URL we will open */
  }
}

function applySecurityPolicy(): void {
  const csp = cspFor(Boolean(DEV_URL))
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
    })
  })

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (event, url) => {
      const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://')
      if (!allowed) {
        event.preventDefault()
        void openExternalSafely(url)
      }
    })
    contents.setWindowOpenHandler(({ url }) => {
      void openExternalSafely(url)
      return { action: 'deny' }
    })
  })
}

/* ----------------------------------------------------------------- window */

/** Window chrome colour, matching the theme so there is no white flash. */
function themeBackground(): string {
  const pref = getSettings().theme
  const dark = pref === 'system' ? nativeTheme.shouldUseDarkColors : pref === 'dark'
  return dark ? '#000000' : '#ffffff'
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 480,
    minHeight: 320,
    show: false,
    backgroundColor: themeBackground(),
    icon: windowIcon(),
    autoHideMenuBar: true,
    title: 'Antigravity Studio',
    webPreferences: {
      preload: preloadPath(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

/* --------------------------------------------------------------- lifecycle */

async function resolveCliPath(): Promise<string> {
  const detection = await detectCli(getSettings().cliPath)
  if (!detection.available || !detection.path) {
    throw new Error(detection.error ?? 'Antigravity CLI not found. Set its path in Settings.')
  }
  return detection.path
}

app.whenReady().then(() => {
  applySecurityPolicy()
  createWindow()
  buildMenu(() => mainWindow)

  const runtime = runtimeDir()
  fs.mkdirSync(runtime, { recursive: true })

  const sessionSettingsFile = buildSessionSettingsFile(getSettings().followConversations)

  /*
   * The CLI rewrites its own settings.json at start-up. The app never writes
   * it, but it does watch it: a semantic change while the app runs is reported
   * rather than passing silently.
   */
  const guard = new SettingsGuard(userSettingsPath(), (change) => {
    guard.saveSnapshot(runtime)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(
        PUSH.settingsChange,
        `The CLI's settings.json changed: ${describeChange(change)}.`,
      )
    }
  })
  guard.capture()
  const guardTimer = setInterval(() => guard.check(), 3000)
  app.on('will-quit', () => clearInterval(guardTimer))

  terminals = new TerminalManager({
    onData: (id, data) => pushTerminalEvent(mainWindow, id, { kind: 'data', data }),
    onExit: (id, exitCode) => pushTerminalEvent(mainWindow, id, { kind: 'exit', exitCode }),
    onLatex: (id, update) => pushLatex(mainWindow, id, update),
    runtimeDir: runtime,
    sessionSettingsFile,
    proxyUrl: getSettings().proxyUrl,
  })

  registerIpc({
    terminals,
    getWindow: () => mainWindow,
    resolveCliPath,
    refreshSessionSettings: () => buildSessionSettingsFile(getSettings().followConversations),
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  // Never leave an orphaned CLI process behind.
  terminals?.killAll()
})
