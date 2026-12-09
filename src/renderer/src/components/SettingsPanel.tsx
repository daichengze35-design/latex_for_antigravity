import { useCallback, useEffect, useState } from 'react'
import type { CliDetection, Settings } from '@shared/types'
import { AGENT_MODES, EFFORT_LEVELS } from '@shared/types'

interface Props {
  settings: Settings
  onClose(): void
  onSaved(next: Settings): void
}

export function SettingsPanel({ settings, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [detection, setDetection] = useState<CliDetection | null>(null)
  const [models, setModels] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)

  const detect = useCallback(async () => {
    setChecking(true)
    try {
      setDetection(await window.api.cli.detect())
      setModels(await window.api.cli.models())
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void detect()
  }, [detect])

  const patch = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) =>
      setDraft((d) => ({ ...d, [key]: value })),
    [],
  )

  const save = useCallback(async () => {
    setSaving(true)
    try {
      onSaved(await window.api.settings.set(draft))
      onClose()
    } finally {
      setSaving(false)
    }
  }, [draft, onClose, onSaved])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Settings" aria-modal="true">
        <div className="modal-head">
          <span>Settings</span>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label className="field-label" htmlFor="cliPath">
              Antigravity CLI
            </label>
            <div className="field-row">
              <input
                id="cliPath"
                className="input"
                value={draft.cliPath}
                placeholder="auto-detect"
                onChange={(e) => patch('cliPath', e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() => void window.api.cli.browse().then((p) => p && patch('cliPath', p))}
              >
                Browse
              </button>
              <button type="button" className="btn" onClick={() => void detect()} disabled={checking}>
                {checking ? '…' : 'Test'}
              </button>
            </div>
            <p className="field-help">
              {detection?.available
                ? `Found: ${detection.path} (${detection.version})`
                : (detection?.error ?? 'Not checked yet.')}
            </p>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cwd">
              Working directory
            </label>
            <div className="field-row">
              <input
                id="cwd"
                className="input"
                value={draft.defaultCwd}
                placeholder="Home directory"
                onChange={(e) => patch('defaultCwd', e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void window.api.cli.browseDir().then((p) => p && patch('defaultCwd', p))
                }
              >
                Choose
              </button>
            </div>
            <p className="field-help">
              Where new sessions start. Antigravity scopes its conversation history to this
              directory.
            </p>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="extraArgs">
              Extra CLI arguments
            </label>
            <input
              id="extraArgs"
              className="input"
              value={draft.extraArgs}
              placeholder="e.g. --add-dir ..\\libs"
              onChange={(e) => patch('extraArgs', e.target.value)}
            />
            <p className="field-help">Passed as argv, exactly as you would type them.</p>
          </div>

          <div className="field-pair">
            <div className="field">
              <label className="field-label" htmlFor="mode">
                Execution mode
              </label>
              <select
                id="mode"
                className="select"
                value={draft.agentMode}
                onChange={(e) => patch('agentMode', e.target.value as Settings['agentMode'])}
              >
                <option value="">default</option>
                {AGENT_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="effort">
                Reasoning effort
              </label>
              <select
                id="effort"
                className="select"
                value={draft.defaultEffort}
                onChange={(e) =>
                  patch('defaultEffort', e.target.value as Settings['defaultEffort'])
                }
              >
                <option value="">CLI default</option>
                {EFFORT_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="proxy">
              Proxy
            </label>
            <input
              id="proxy"
              className="input"
              value={draft.proxyUrl}
              placeholder="http://127.0.0.1:10808"
              onChange={(e) => patch('proxyUrl', e.target.value)}
            />
            <p className="field-help">
              agy is a Go program: it reads HTTP_PROXY/HTTPS_PROXY and ignores the Windows
              system proxy. Empty inherits the environment.
            </p>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="follow">
              Follow conversations
            </label>
            <label className="check-row">
              <input
                id="follow"
                type="checkbox"
                checked={draft.followConversations}
                onChange={(e) => patch('followConversations', e.target.checked)}
              />
              <span>
                Install the title hook so the formulas panel follows `/resume`, `/fork` and
                `/clear`. Turn off to leave the CLI's settings untouched.
              </span>
            </label>
          </div>

          <div className="field-pair">
            <div className="field">
              <label className="field-label" htmlFor="theme">
                Theme
              </label>
              <select
                id="theme"
                className="select"
                value={draft.theme}
                onChange={(e) => patch('theme', e.target.value as Settings['theme'])}
              >
                <option value="dark">dark</option>
                <option value="light">light</option>
                <option value="system">system</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="fontSize">
                Font size
              </label>
              <input
                id="fontSize"
                className="input"
                type="number"
                min={9}
                max={24}
                value={draft.fontSize}
                onChange={(e) => patch('fontSize', Number(e.target.value) || 14)}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="fontFamily">
              Font family
            </label>
            <input
              id="fontFamily"
              className="input"
              value={draft.fontFamily}
              onChange={(e) => patch('fontFamily', e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="scrollback">
              Scrollback lines
            </label>
            <input
              id="scrollback"
              className="input"
              type="number"
              min={500}
              max={100000}
              step={500}
              value={draft.scrollback}
              onChange={(e) => patch('scrollback', Number(e.target.value) || 5000)}
            />
          </div>

          {models.length > 0 && (
            <p className="field-help">
              Available models: <code>{models.join(', ')}</code>
            </p>
          )}
        </div>

        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
