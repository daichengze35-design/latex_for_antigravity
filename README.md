# Antigravity Studio

A desktop front-end for the local [Antigravity CLI](https://antigravity.google/docs/cli) (`agy`)
that adds the one thing a terminal cannot do: **typeset LaTeX**.

It is not a reimplementation of the interface. `agy` runs in a real pseudo-terminal, its output
is forwarded byte-for-byte to an embedded terminal emulator, and your keystrokes go straight
back. The banner, the prompt box, the spinner and the status line are all drawn by the CLI
itself.

Alongside that, a panel reads the conversation `agy` records on disk and renders its formulas
with KaTeX.

## Requirements

- **Antigravity CLI** (`agy`), installed and signed in. `%LOCALAPPDATA%\agy\bin\agy.exe` on
  Windows by default.
- **Node.js 22+** — only to build the app, not to run a packaged build.

The app never touches your OAuth credentials.

## Getting started

```bash
npm install
npm run dev          # development, with hot reload
npm run build        # bundles into out/
npm run build:win    # Windows installer -> release/
```

On a network where GitHub is unreachable, set the proxy before the first `npm install` and
before `npx install-electron`:

```bash
export HTTPS_PROXY=http://127.0.0.1:10808
```

Checks:

```bash
npm run typecheck
npm test                 # unit tests
npm run test:integration # real files, throwaway profile
```

The icon is Antigravity's own mark, read from the installed app at packaging time:

```bash
python scripts/make-icon.py   # needs Pillow; writes build/icon.png and build/icon.ico
```

## Using it

The window opens straight into an `agy` session. Everything works the way it does in a terminal,
because it *is* a terminal.

| Shortcut | Action |
| --- | --- |
| `Ctrl+N` / `Ctrl+R` | New session / restart session |
| `Ctrl+Shift+R` | Continue the most recent conversation (`--continue`) |
| `Ctrl+O` | Open a saved conversation, with search |
| `Ctrl+Shift+O` | Choose the working directory |
| `Ctrl+,` | Settings |
| `Ctrl+M` | Toggle the formulas panel |
| `Ctrl+±`, `Ctrl+0` | Font size |
| `Ctrl+Shift+C` | Copy the selection |
| `Ctrl+C` | Copy if something is selected, otherwise interrupt the running turn |

## How it works

```
keystrokes ──IPC──▶ node-pty ──▶ agy
xterm.js   ◀──IPC── raw PTY bytes
                title hook ──▶ conversation_id / agent_state
maths panel ◀── tail of ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl
```

Starting a session closes the one it replaces, so two CLIs never write to the same workspace at
once.

**Why not `--output-format stream-json`.** That mode emits no interface at all, so the UI would
have to be rebuilt by hand. Forwarding a real PTY keeps fidelity automatic. The structured output
remains the right choice for anything that needs to *read* a conversation — which is exactly what
the panel does, so it reads the transcript instead of the stream.

**Why a title hook.** A transcript cannot say which conversation is on screen: `/resume` and
`/fork` switch conversations without writing anything until the next turn. `agy` will run a
command whenever its state changes and pipe it a JSON payload containing `conversation_id` and
`agent_state`. The app merges that `title` block into the CLI's settings *for the session only*
(`--settings`), via a file it owns. It never writes the user's `settings.json`.

**Why `--settings` has to be a full merge.** `--settings` replaces the user's settings rather
than merging into them. The app therefore reads `~/.gemini/antigravity-cli/settings.json` first,
merges its own keys, and passes the result from its own runtime directory.

**The CLI's settings file is watched, not written.** The CLI rewrites that file on start-up by
itself; the app takes a key-level baseline and reports a real change (a key added, removed or
altered) once, keeping a copy of the previous contents for diagnosis.

**Conversations are listed, not guessed.** `Ctrl+O` runs `agy conversations list`, which is the
CLI's own record of what exists, so the picker can open any saved conversation by id.

## Layout

```
src/
  shared/     types + IPC channel whitelist
  main/
    agy/      sessionSettings (merge), titleHook, sessionState (tail), cliState (paths),
              settingsGuard (watches the CLI's settings.json)
    terminal/ TerminalSession, TerminalManager, transcriptTail, transcriptParse
    ipc, settings, menu, cliDetect, workingDirectory, index
  preload/    the contextBridge surface
  renderer/   React: terminal view, formulas panel, settings, conversation picker
```

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- The renderer sees only a fixed API; IPC channels come from a shared whitelist.
- A strict CSP with no inline script.
- KaTeX runs with `trust: false`.
- Extra CLI arguments are passed as an argv array, never a shell string.
- External links open in the system browser; the window cannot navigate away.
- The user's `~/.gemini` settings are read, never written; a change made while the app runs is
  reported, not applied.

## License

MIT
