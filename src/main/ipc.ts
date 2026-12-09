/**
 * All main-process IPC handlers.
 *
 * Handlers validate their own payloads: the renderer is treated as untrusted,
 * since everything it displays originates in a PTY stream.
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { INVOKE, PUSH, SYNC } from '@shared/channels'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { detectCli, listConversations, listModels } from './cliDetect'
import { resolveDefaultCwd } from './workingDirectory'
import { getSettings, runtimeDir, setSettings } from './settings'
import { installTitleHook, titleSettingsBlock } from './agy/titleHook'
import { readUserSettings, writeSessionSettings } from './agy/sessionSettings'
import type { TerminalManager } from './terminal/TerminalManager'
import type { LatexUpdate, TerminalEvent } from '@shared/types'

function asString(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v) throw new Error(`Invalid "${field}": expected a non-empty string.`)
  return v
}

export interface IpcContext {
  terminals: TerminalManager
  getWindow: () => BrowserWindow | null
  /** Resolve the CLI path, or throw with a message the UI can show. */
  resolveCliPath: () => Promise<string>
  /** Rebuild the merged session settings file and return its path. */
  refreshSessionSettings: () => string
}

export function registerIpc(ctx: IpcContext): void {
  const { terminals } = ctx

  /* ------------------------------------------------------------------- CLI */

  ipcMain.handle(INVOKE.cliDetect, async () => detectCli(getSettings().cliPath))

  ipcMain.handle(INVOKE.cliBrowse, async () => {
    const win = ctx.getWindow()
    if (!win) return null
    const res = await dialog.showOpenDialog(win, {
      title: 'Select the Antigravity CLI executable',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Executable', extensions: ['exe'] }]
          : [{ name: 'All files', extensions: ['*'] }],
    })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  ipcMain.handle(INVOKE.cliBrowseDir, async () => {
    const win = ctx.getWindow()
    if (!win) return null
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose a working directory',
      properties: ['openDirectory', 'createDirectory'],
    })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })

  ipcMain.handle(INVOKE.cliModels, async () => {
    const detection = await detectCli(getSettings().cliPath)
    if (!detection.available || !detection.path) return []
    return listModels(detection.path)
  })

  /* --------------------------------------------------------- conversations */

  ipcMain.handle(INVOKE.conversationsList, async () => {
    const detection = await detectCli(getSettings().cliPath)
    if (!detection.available || !detection.path) return []
    return listConversations(detection.path)
  })

  /* -------------------------------------------------------------- terminal */

  ipcMain.handle(INVOKE.terminalCreate, async (_e, raw: unknown) => {
    const p = (raw ?? {}) as Record<string, unknown>
    const settings = getSettings()
    const cliPath = await ctx.resolveCliPath()

    const cols = typeof p.cols === 'number' ? Math.floor(p.cols) : 80
    const rows = typeof p.rows === 'number' ? Math.floor(p.rows) : 24

    // Arguments come from settings plus whatever the caller supplied. They are
    // passed as an argv array, never a shell string, so quoting cannot smuggle
    // a second command.
    const extra = [
      ...settings.extraArgs.split(/\s+/).filter(Boolean),
      ...(settings.agentMode ? ['--mode', settings.agentMode] : []),
      ...(settings.defaultEffort ? ['--effort', settings.defaultEffort] : []),
      ...(Array.isArray(p.args) ? p.args.filter((a): a is string => typeof a === 'string') : []),
    ]

    const cwd =
      typeof p.cwd === 'string' && p.cwd
        ? p.cwd
        : settings.defaultCwd ||
          resolveDefaultCwd({
            portableDir: process.env.PORTABLE_EXECUTABLE_DIR,
            isPackaged: app.isPackaged,
            exePath: app.getPath('exe'),
            devCwd: process.cwd(),
            home: app.getPath('home'),
          })

    const resumeConversationId =
      typeof p.resumeConversationId === 'string' && p.resumeConversationId
        ? p.resumeConversationId
        : undefined
    const continueLast = p.continueLast === true

    const info = terminals.create(
      cliPath,
      { cwd, cols, rows, resumeConversationId, continueLast },
      extra,
    )
    if (resumeConversationId) terminals.pinConversation(info.id, resumeConversationId)
    return info
  })

  ipcMain.handle(INVOKE.terminalWrite, async (_e, raw: unknown) => {
    const p = (raw ?? {}) as Record<string, unknown>
    terminals.write(asString(p.id, 'id'), typeof p.data === 'string' ? p.data : '')
  })

  ipcMain.handle(INVOKE.terminalResize, async (_e, raw: unknown) => {
    const p = (raw ?? {}) as Record<string, unknown>
    const cols = Number(p.cols)
    const rows = Number(p.rows)
    if (!Number.isFinite(cols) || !Number.isFinite(rows)) return
    terminals.resize(asString(p.id, 'id'), Math.floor(cols), Math.floor(rows))
  })

  ipcMain.handle(INVOKE.terminalKill, async (_e, raw: unknown) => {
    terminals.kill(asString((raw as Record<string, unknown>)?.id, 'id'))
  })

  ipcMain.handle(INVOKE.terminalList, async () => terminals.list())

  ipcMain.handle(INVOKE.terminalLatexReload, async (_e, raw: unknown) => {
    terminals.reloadLatex(asString((raw as Record<string, unknown>)?.id, 'id'))
  })

  /* -------------------------------------------------------------- settings */

  ipcMain.handle(INVOKE.settingsGet, async () => getSettings())

  ipcMain.handle(INVOKE.settingsSet, async (_e, raw: unknown) => {
    const patch = (raw ?? {}) as Partial<Settings>
    // Whitelist: never let arbitrary keys into the settings file.
    const clean: Partial<Settings> = {}
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (key in patch && patch[key] !== undefined) {
        ;(clean as Record<string, unknown>)[key] = patch[key]
      }
    }
    const next = setSettings(clean)
    // The merged file rides every new session; keep it current.
    ctx.refreshSessionSettings()
    return next
  })

  /* ---------------------------------------------------------------- system */

  // Synchronous by necessity: the renderer resolves the theme before first
  // paint. Registered with `on`/`returnValue` rather than `handle`.
  ipcMain.on(SYNC.resolveTheme, (event) => {
    const pref = getSettings().theme
    event.returnValue =
      pref === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : pref
  })

  // Copying is done here rather than in the renderer: navigator.clipboard is
  // not reliably available on a file:// page, which is how a packaged build
  // loads.
  ipcMain.handle(INVOKE.systemCopyText, async (_e, raw: unknown) => {
    const text = (raw as Record<string, unknown> | undefined)?.text
    if (typeof text === 'string' && text) clipboard.writeText(text)
  })

  ipcMain.handle(INVOKE.systemOpenExternal, async (_e, raw: unknown) => {
    const url = (raw as Record<string, unknown> | undefined)?.url
    if (typeof url !== 'string') return
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return
    await shell.openExternal(url)
  })
}

/**
 * Builds the `--settings` file for the next session: the user's own settings
 * with the app's title hook merged in, written under the app's runtime dir.
 *
 * Returns an empty string when following conversations is switched off, which
 * makes the terminal skip `--settings` entirely.
 */
export function buildSessionSettingsFile(followConversations: boolean): string {
  if (!followConversations) return ''
  const dir = runtimeDir()
  const cmdPath = installTitleHook(path.join(dir, 'hooks'))
  const merged = writeSessionSettings(dir, readUserSettings(), titleSettingsBlock(cmdPath))
  if (!fs.existsSync(merged)) return ''
  return merged
}

export function pushTerminalEvent(
  win: BrowserWindow | null,
  id: string,
  event: TerminalEvent,
): void {
  if (!win || win.isDestroyed()) return
  win.webContents.send(PUSH.terminalEvent, { id, event })
}

export function pushLatex(win: BrowserWindow | null, id: string, update: LatexUpdate): void {
  if (!win || win.isDestroyed()) return
  win.webContents.send(PUSH.latexUpdate, { id, update })
}
