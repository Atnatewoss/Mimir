# Mimir

A minimal, keyboard-first terminal workspace for Linux. Built with Bun,
TypeScript and [OpenTUI](https://github.com/sst/opentui).

The first milestone is the **Terminal** tab: a real PTY-backed shell with
multiple sessions and splits. The other tabs are deliberate, clearly marked
placeholders.

## Requirements

- Linux (the process probes read `/proc`)
- Bun 1.4 or newer
- A shell (`zsh`, `bash` or `sh`)

## Run

```sh
bun install
bun run start        # or: bun run dev
bun run typecheck
```

Mimir creates its config on first start at
`$XDG_CONFIG_HOME/mimir/config.json` (`~/.config/mimir/config.json`).

## Keys

Tabs are navigation, sessions are shells. Switching tabs never stops a shell.

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+6` | Go to tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+N` | New session (split beside the current one) |
| `Alt+W` | Close session (asks first if a process is running) |
| `Alt+C` | Copy the mouse selection |
| `Alt+S` | Session switcher |
| `Alt+Q` | Quit Mimir |
| `?` | Shortcuts overlay (outside the shell; inside use `Ctrl+W ?`) |
| `Esc` | Close an overlay, dismiss the first-run hint |

`Ctrl+W` is a prefix, so it is never passed to the shell as kill-word:

| Keys | Action |
| --- | --- |
| `Ctrl+W S` / `Ctrl+W V` | Split horizontally / vertically |
| `Ctrl+W H J K L` | Focus pane left / down / up / right |
| `Ctrl+W Shift+H J K L` | Resize the active pane |
| `Ctrl+W N` / `Ctrl+W P` | Next / previous session |
| `Ctrl+W W` | Session switcher |
| `Ctrl+W R` | Rename session |
| `Ctrl+W Q` | Close pane |
| `Ctrl+W ?` | Shortcuts overlay |

Anything unknown after the prefix is forwarded to the shell instead of being
dropped. The prefix times out after 1.5 s.

`Ctrl+C` reaches the shell. Use `Alt+Q` (or `Ctrl+W Q`) rather than `Ctrl+C` to
close Mimir.

## Configuration

`config.json` is JSON; missing or invalid keys fall back to the defaults, so old
files keep working.

```json
{
  "terminal": {
    "shell": "auto",
    "args": ["-l"],
    "prefix": "ctrl+w",
    "scrollbackBytes": 1000000,
    "confirmOnActiveWork": true
  },
  "keyboard": {
    "nextTab": "ctrl+tab",
    "prevTab": "ctrl+shift+tab",
    "newSession": "ctrl+n",
    "closeSession": "alt+w",
    "copySelection": "alt+c",
    "quit": "alt+q",
    "help": "?",
    "sessionSwitcher": "alt+s",
    "tabSlots": ["alt+1", "alt+2", "alt+3", "alt+4", "alt+5", "alt+6"]
  },
  "ui": {
    "targetFps": 30,
    "hintsDismissed": false
  }
}
```

Chords are written `ctrl+shift+letter`, `alt+letter` or a single character.

`closeSession` defaults to `Alt+W` rather than `Ctrl+Shift+W`, and
`copySelection` defaults to `Alt+C` rather than `Ctrl+Shift+C`: in terminals
without the kitty keyboard protocol, shifted letters are reported without the
shift, so `Ctrl+Shift+W` becomes the `Ctrl+W` prefix and `Ctrl+Shift+C` becomes
`Ctrl+C` (an interrupt). Configure the shifted chords if your terminal supports
the kitty protocol.

## Layout

```
src/app          Shell: App state, tab bar, status bar, workspace layers, overlays
src/core         Config, chord parsing, keymap, prefix controller, session registry
src/modules      terminal/ (PTY sessions, layout tree, terminal view) + tab placeholders
src/services     process (PTY, /proc probes), clipboard, config store
src/types        Shared tab and session types
```

## Terminal implementation

OpenTUI ships a Ghostty-backed VT parser (`EmbeddedTerminalRenderable`) as a
screen component. It is a screen, not a process. Mimir pairs it with a real PTY
from Bun (`Bun.spawn` with `terminal`): bytes from the shell are written into
the emulator, and keys the app does not claim are written back to the PTY.

Terminal apps are not embedded as OpenTUI components — the terminal tab itself is
the embedded terminal.

- Sessions live in the workspace, not in a tab view, so tab switches preserve
  scrollback and layout.
- All tab views stay mounted; only visibility changes.
- The single-pane view draws no border; split panes get titled frames.
- Resizing moves the nearest matching divider (clamped to 15–85%).
- "Active work" is detected from `/proc/<pid>/task/<pid>/children`, ignoring
  zombies, and only when you ask to close something — there is no polling.
- Quitting or receiving `SIGTERM`/`SIGINT`/`SIGHUP` disposes every PTY, so no
  shells are left behind.
- Clipboard writes try `wl-copy`, then `xclip`, then OSC 52.

## Not implemented yet

Editor, Browser, YouTube, Notes and System are placeholders that say so. There is
no file manager, plugin system, remote sessions or persistence of sessions across
restarts.
