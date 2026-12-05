# Mimir

A minimal, keyboard-first terminal workspace for Linux. Built with Bun,
TypeScript and [OpenTUI](https://github.com/sst/opentui).

Mimir is a **TUI workspace, not a terminal emulator**. It orchestrates tools you
already use: shells and Neovim run in real PTYs, videos play in mpv, pages open
in your browser. Mimir owns the workspace, the navigation and the state; it does
not pretend to render a browser engine or a video decoder into terminal cells.

## Two kinds of tabs

- **Native modules** render themselves: Notes (Markdown on disk) and System
  (`/proc`, `/sys`).
- **Integrations** launch or drive real tools: Terminal (PTY + your shell),
  Editor (Neovim), Browser (your default browser), YouTube (`yt-dlp` + `mpv`).

| Tab | Kind | What actually runs |
| --- | --- | --- |
| Terminal | native UI, real PTY | zsh/bash, splits, sessions |
| Editor | integration | Neovim, opened in a terminal pane |
| Browser | integration | `xdg-open` and your default browser |
| YouTube | integration | `yt-dlp` search, mpv playback |
| Notes | native | Markdown files in one directory |
| System | native | `/proc`, `/sys`, `statfs` |

## Requirements

- Linux (process probes read `/proc`; the system tab reads `/sys`)
- Bun 1.4 or newer
- A shell (`zsh`, `bash` or `sh`)
- For integrations, whichever tools you want: Neovim, `xdg-open` + a browser,
  `yt-dlp` and `mpv`. Missing tools are reported in the tab, not faked.

## Run

```sh
bun install
bun run start          # or: bun run dev
bun test
bun run typecheck
bun run build          # dist/mimir, a standalone binary
```

```sh
mimir                  # restore the last layout
mimir --fresh          # start with one clean shell
mimir --layout api     # start from a layout saved in the palette
mimir --check-config   # validate chords and print the config path
mimir --help
```

Mimir creates its config on first start at
`$XDG_CONFIG_HOME/mimir/config.json` (`~/.config/mimir/config.json`) and saves
the workspace layout to `$XDG_STATE_HOME/mimir/sessions.json`
(`~/.local/state/mimir/sessions.json`). Named layouts live next to it in
`layouts.json`.

Editing `config.json` while Mimir runs is picked up within a moment: chords,
scrollback, browser/editor/notes settings and the theme all apply without a
restart. Running shells keep their environment; new sessions use the new
config.

## Keys

Tabs are navigation, sessions are shells. Switching tabs never stops a shell.

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+6` | Go to tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Alt+P` | Command palette |
| `Ctrl+N` | New session (split beside the current one) |
| `Alt+W` | Close session (asks first if a process is running) |
| `Alt+C` | Copy the mouse selection |
| `Alt+S` | Session switcher |
| `Alt+Q` | Quit Mimir |
| `Alt+T` | Switch between the dark and light theme |
| `?` | Shortcuts overlay (outside the shell; inside use `Ctrl+W ?`) |
| `Esc` | Close an overlay or leave an input field |

`Ctrl+W` is a prefix, so it is never passed to the shell as kill-word:

| Keys | Action |
| --- | --- |
| `Ctrl+W S` / `Ctrl+W V` | Split horizontally / vertically |
| `Ctrl+W H J K L` | Focus pane left / down / up / right |
| `Ctrl+W Shift+H J K L` | Resize the active pane |
| `Ctrl+W [ / ]` | Scroll history by a page (the wheel works too) |
| `Ctrl+W g` / `Ctrl+W Shift+G` | Oldest / newest line |
| `Ctrl+W N` / `Ctrl+W P` | Next / previous session |
| `Ctrl+W W` | Session switcher |
| `Ctrl+W R` | Rename session |
| `Ctrl+W Q` | Close pane |
| `Ctrl+W ?` | Shortcuts overlay |

Anything unknown after the prefix is forwarded to the shell instead of being
dropped. The prefix times out after 1.5 s.

### Inside modules

| Keys | Action |
| --- | --- |
| `/` | Focus the filter or search field |
| `j` / `k` | Move through a list |
| `Enter` | Open a file, play a video, open an address |
| `n` | New note (Notes) |
| `e` | Open in your editor (Notes, Editor) |
| `a` | Add to the queue (YouTube) |
| `Shift+P` | Play the next queued video (YouTube) |
| `o` | Open the selected video in the browser (YouTube) |

### Kitty keyboard protocol

Mimir enables the kitty keyboard protocol when the terminal supports it, so
shifted chords arrive distinctly. Without it, `Ctrl+Shift+C` is reported as
`Ctrl+C`, which is why the defaults use `Alt+C` and `Alt+W` rather than shifted
letters. `--check-config` warns about chords that need the protocol.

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
    "commandPalette": "alt+p",
    "tabSlots": ["alt+1", "alt+2", "alt+3", "alt+4", "alt+5", "alt+6"]
  },
  "browser": {
    "command": "xdg-open",
    "bookmarks": [
      { "title": "GitHub", "url": "https://github.com" },
      { "title": "MDN", "url": "https://developer.mozilla.org" }
    ]
  },
  "editor": { "command": "auto", "root": "auto" },
  "notes": { "directory": "auto" },
  "ui": { "targetFps": 30, "theme": "dark", "hintsDismissed": false }
}
```

`ui.theme` is `"dark"` or `"light"`; `Alt+T` flips it and saves the choice.

`editor.command: "auto"` uses `$EDITOR`, then `nvim`, `vim`, `nano`, `vi`.
`editor.root: "auto"` is the directory Mimir was started from.
`notes.directory: "auto"` is `$XDG_DATA_HOME/mimir/notes`.

## Architecture

```
src/app          Shell: state, tab bar, status bar, module layers, overlays
src/core         Config, config checks, chords, keymap, prefix, session registry
src/modules      terminal/ (PTY, layout, emulator view) + one directory per tab
src/services     process (PTY, /proc), clipboard, config/state stores, integrations
src/types        Shared tab and session types
test/            Unit tests and an in-process UI test
```

- Sessions live in the workspace, not in a tab view, so tab switches preserve
  scrollback and layout.
- All tab views stay mounted; only visibility changes, so searches and selections
  survive a glance at another tab.
- The layout is saved (debounced) and restored on start; `--fresh` skips it.
  Only structure and directories are stored, never command output.
- A single pane draws no border; split panes get titled frames.
- "Active work" is detected from `/proc/<pid>/task/<pid>/children`, ignoring
  zombies, and only when you ask to close something — there is no idle polling.
- The System module samples once a second and only while its tab is visible.
- Quitting, `SIGTERM`, `SIGINT`, `SIGHUP`, or even `SIGKILL` closes every PTY, so
  no shells are left behind.
- Clipboard writes try `wl-copy`, then `xclip`, then OSC 52. Clipboard tools stay
  resident while they own the selection, so Mimir does not wait for them to exit.

## Attention, layouts and themes

- A session that produces output (or rings the bell) while you are looking at
  another tab, or at another pane, gets a marker: `·` for output, `●` for a
  bell. The Terminal tab shows a dot, the status bar counts waiting sessions, and
  the switcher lists them. Opening the pane clears its marker. This is driven by
  the PTY byte stream — no timers, no polling.
- The palette saves the current pane tree and its directories under a name, and
  loads or deletes named layouts. `mimir --layout <name>` starts from one.
- `ui.theme` picks a dark or light palette; `Alt+T` switches and persists it.
- The config file is watched; changes apply without a restart.

## Not implemented yet

- Attaching a second Mimir to a running one (layouts are snapshots, not sockets).
- Desktop notifications: badges are in-TUI only.
- Editing notes inside Mimir (they open in your editor) and in-app config editing.
- Per-project configuration files.
- In-TUI YouTube playback controls: mpv owns its window and its own keys; Mimir
  shows what is playing.
