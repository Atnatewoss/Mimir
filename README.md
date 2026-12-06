# Mimir

A minimal, keyboard-first terminal workspace for Linux. Built with Bun,
TypeScript and [OpenTUI](https://github.com/sst/opentui).

Mimir is a **TUI workspace, not a terminal emulator**. It orchestrates tools you
already use: shells and Neovim run in real PTYs. Browser pages are different:
tinybrowser, an experimental in-process WebAssembly browser engine, loads the
real document while Mimir renders a reader view and its own navigation. Firefox
stays opt-in.

## Two kinds of tabs

- **Native modules** render themselves: Notes (Markdown on disk), System
  (`/proc`, `/sys`, plus ambient weather), the Browser reader around tinybrowser, and Files with
  image and video previews. Network shows interfaces and live throughput from
  the same local kernel state. Profile inventories accounts, AI models and
  their detection settings.
- **Repos** inventories local checkouts and GitHub repositories together,
  recent first, with read-only git status, diffs, pull requests and a fork page.
- **Integrations** launch or drive real tools: Workbench (PTY + your shell +
  Neovim), and Movies (flix-cli + fzf + mpv). Browser can hand a page to your
  desktop browser only when you ask it to.

| Tab | Kind | What actually runs |
| --- | --- | --- |
| Workbench | native UI, real PTY | zsh/bash, splits, sessions, Neovim |
| Browser | in-process engine | tinybrowser WASM, live raster viewport, clicks, wheel, typing |
| Notes | native | Markdown files in one directory |
| System | native | `/proc`, `/sys`, `statfs`, wttr.in weather |
| Files | native | device files, image previews, MP4/H.264 video, text previews |
| Network | native | `/proc/net`, `/sys/class/net`, live interface throughput |
| Movies | integration | flix-cli search, fzf picker, mpv playback |
| Profile | native | local/remote account metadata, AI inventory, detection settings |
| Repos | native | local git checkouts, `gh` repository and pull-request lists |

## Workbench

Workbench is the one place for project work. It is the terminal tab: real
shells, tabs and split panes, with `nvim` available directly from the shell for
editing. There is no separate Editor tab to navigate to; run `nvim`, `nvim .`,
or `nvim path/to/file` in any pane and it opens in that pane. `Alt+1` returns to
Workbench, and prefix commands work while Neovim is open. The prefix is `Ctrl+G`
so Neovim keeps `Ctrl+W` for its own window commands.

## Browser

Browser is an in-process graphical viewport, not Firefox inside a cell grid.
tinybrowser loads the real document and Mimir displays its rendered viewport
through OpenTUI's graphics path (Kitty, sixel or blocks as available), refreshing
while the tab is visible. The engine receives trusted pointer, wheel, hover,
double-click, keyboard and text input, so links, buttons, form fields and
ordinary page widgets work.

Above the page, the native chrome has a browser tab strip, back, forward, reload
and home buttons, and an address bar with the current scheme's security marker.
The start screen is a grid of quick links; `t` opens another tab from the strip.

- Click the page to focus it, or press `f`. Keys then go to the page; `Esc`
  returns to Mimir's browser controls. `Ctrl+L` always opens the address bar.
- The wheel scrolls the page and input is followed by an immediate re-render.
  Terminal resizes also re-render automatically; `Shift+V` is available for a
  manual refresh.
- `u` or `/` opens the address bar; `h` / `l` goes back / forward, `r` reloads.
- `t` opens another browser tab, `w` closes one, and `[` / `]` or `1…9` switch.
- `v` switches to the readable text/link view. In that view `j` / `k` selects a
  link and `Enter` follows it.
- `o` explicitly opens the current page with `xdg-open`, respecting
  `browser.command`; nothing launches Firefox automatically.

Switching Mimir tabs or browser tabs preserves each page, its history and its
`sessionStorage`; cookies and storage are shared across browser tabs and saved
between runs in `browser.json`. The start screen lists the configured
bookmarks; the defaults are GitHub, YouTube, Gmail, X, Discord, Reddit,
cheat.sh, w3m, Google Drive and Browsh. A config still holding the old six
untouched defaults is upgraded once so the new bookmarks appear without
disturbing a curated list.

The engine is deliberately behind `src/services/browser/backend.ts`. The
viewport is a raster image, so native text selection and browser developer tools
are not available; the reader view is the selectable text path. File pickers and
drag-and-drop are not wired. Pages are read when
`DOMContentLoaded` fires; JavaScript runs on QuickJS-ng without a JIT, so heavy
pages are slower than in Firefox. The embedded fallback font covers Basic Latin,
so some non-Latin text may render as missing glyphs. The page viewport is
1280×760 CSS pixels and is fitted to the terminal area.

## Files

Files starts in your home directory and browses the real filesystem. `j` / `k`
selects, `Enter` or `l` opens a folder (or hands a file to `xdg-open`), and `h`
or `Backspace` goes to the parent. `H` jumps home and `R` goes to the filesystem
root, so mounted disks and other devices are reachable from the same list.

- Images (PNG, JPEG, WebP and GIF) render inline through OpenTUI's native image
  node. MP4/H.264 video plays inline through the native video node; `Space`
  pauses or resumes it and `m` toggles its audio track. Video previews are
  unloaded when you leave the tab, so they do not keep playing in the background.
- Text and source files show a bounded preview. PDFs, audio, archives and video
  codecs the native decoder does not support stay as metadata; `o` opens them
  with the desktop handler.
- `/` filters the current folder, `.` shows hidden entries, `r` reloads, and `o`
  opens the selection with `xdg-open`. Symlinks are marked with `@`.
- `Alt+5` opens Files. Configs written before this tab existed are padded with
  the missing default tab slot on load.

## Network

Network reads the machine's current interfaces without sending traffic. It
shows the IPv4 default route and gateway, addresses, DNS servers, negotiated
link speed, wireless signal when the driver exports it, totals, errors and
dropped packets.

Download and upload are the change in `/proc/net/dev` byte counters between
samples, so they show current traffic rather than an external bandwidth test.
Sampling runs once a second only while the tab is visible. Other non-loopback
interfaces, including virtual and container bridges, are listed below the active
one. `Alt+6` opens Network; older configs gain the slot on load.

## Weather

System includes a compact weather card from [wttr.in](https://wttr.in). It is
ambient information, not a separate destination: current conditions, feels-like
temperature, humidity, wind, rain and a short forecast sit beside the machine
readings. Press `l` to set a city or postcode, or leave the field blank to let
wttr.in resolve an approximate location from the network's IP address. The
choice is stored in `weather.json` beside `config.json`.

Weather is fetched only while System is the visible tab and is cached for ten
minutes; `r` forces a refresh. Mimir sends the location (or an empty query) to
wttr.in and nothing else. No API key is needed, and a failed request leaves the
rest of System usable.

## Movies

Movies is a launcher around the real flix-cli flow, not another catalogue or
player. Search any title, or use the Modern, Classics and Television shelves as
starting points. For a series, open TV episode options to pass a season and an
episode or range. `Enter` opens flix-cli in a terminal pane; its fzf picker
chooses the result and **mpv** opens the stream in its own window. No other video
engine is used.

The tab checks for `flix-cli`, `mpv` and `fzf` and reports exactly what is
missing; it will not pretend playback is available. Install flix-cli with
`pipx install flix-cli`; on Debian/Ubuntu, install the other two with
`sudo apt install mpv fzf` (or use your distribution's package names). The tab
re-checks the tools when it becomes active, so no restart is needed after an
install. The selected shelf card is a preview; `Enter` or the **PLAY** button
starts the search.
flix-cli's upstream README marks the project as discontinued in favour of luffy;
Mimir keeps the flix-cli integration because that is the requested tool.

`Alt+7` opens Movies; older configs gain the slot on load.

## Profile

Profile is a local inventory for the identities you already have. It keeps
**metadata only** in `profiles.json` next to `config.json`: name, provider,
handle, URL, note, category, local/remote scope and a favorite flag. Mimir never
stores passwords, OAuth tokens or API-key values, and it does not sign in to or
poll remote services. Opening a remote account is a normal URL or `mailto:` open
through your desktop handler.

The **Accounts** view groups manual entries by local and remote scope and adds
read-only detections from the machine:

- the global git `user.name` / `user.email` identity;
- accounts reported by `gh auth status` (the token line is never copied);
- email identities found in Thunderbird profiles;
- whether the matching account is local or remote.

Manual accounts support `n` new, `e` edit, `f` favorite, `o` open, `c` copy the
handle, and `d` delete. Detected accounts are read-only; add a manual account if
you want an editable copy. `/` filters by name, provider, handle, note, category
or scope.

The **AI Models** view lists models reported by `ollama list` and shows which
known provider environment variables are set. It checks variable names only;
values are never read. Provider rows are an inventory, not a chat client.

**Settings** controls each detector, the default scope for new accounts, and
refreshes detection immediately when changed. Detection runs only while the
tab is visible or after an explicit refresh, and every detector can be turned
off. The tab itself is native: no extra process is started except the short
`git`, `gh` and `ollama` queries used for detection.

`Alt+8` opens Profile; older configs gain the slot on load. Use `Tab` to move
between Accounts, AI Models and Settings, or `1` / `2` / `3`. In a form, Enter
moves to the next field, `Ctrl+S` saves and `Esc` cancels.

## Repos

Repos is a recent-first inventory of the repositories you already have. It
does not clone or push anything; it reads the local checkout and the
authenticated GitHub CLI, then hands repository and pull-request pages to
Mimir's Browser tab.

- `s` sets the **local parent** folder. Its immediate children are checked for
  a `.git` directory (or worktree file); it does not recursively walk your
  home directory. Each checkout shows its branch, dirty marker, ahead/behind
  count, last commit, author, path and `origin` URL.
- `Shift+S` sets a GitHub owner or organization. Leave it blank to use the
  account already authenticated by `gh`.
- `1` / `2` / `3` switch Local, Remote or All; All is sorted by most recent
  activity across both. `/` filters names, paths, owners and languages, and
  `r` refreshes. Results are cached for one minute.
- `Enter` or `o` opens the selected repository on GitHub in Mimir's Browser.
  `p` lists recent pull requests (open and closed), `d` shows a local working
  tree diff, `f` opens GitHub's fork page, `y` copies the path or URL and `c`
  copies the clone URL.
- The local scan is read-only: no checkout, pull, fetch, push, fork or branch
  mutation happens here. Creating a fork is deliberately left to GitHub's
  fork page. Authentication stays in `gh`; Mimir never reads a token.

The local parent and remote owner live in `repos.json` beside `config.json`.
`Alt+9` opens Repos; older configs gain the slot on load.

## Requirements

- Linux (process probes read `/proc`; the system tab reads `/sys`)
- Bun 1.4 or newer
- A shell (`zsh`, `bash` or `sh`)
- For optional integrations: Neovim; `xdg-open` + a browser for the explicit
  Firefox action; `flix-cli`, `mpv` + `fzf` for Movies; and `git`, `gh`,
  Thunderbird or Ollama for the corresponding Profile/Repos detections.
  Missing tools are reported in the tab, not faked. Browser's tinybrowser
  engine ships as a project dependency and needs no separate install.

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
`layouts.json`. Manual accounts and detector settings live beside the config in
`profiles.json` (mode `0600`).
The optional weather location lives in `weather.json` beside it.
The Repos local parent and GitHub owner live in `repos.json` beside it.

Editing `config.json` while Mimir runs is picked up within a moment: chords,
scrollback, browser/editor/notes settings and the theme all apply without a
restart. Running shells keep their environment; new sessions use the new
config.

## Keys

Tabs are navigation, sessions are shells. Switching tabs never stops a shell.

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+9` | Go to tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Alt+P` | Command palette |
| `Ctrl+N` | New terminal session (split beside the current one) |
| `Alt+W` | Close session (asks first if a process is running) |
| `Alt+C` | Copy the mouse selection |
| `Alt+S` | Session switcher |
| `Alt+Q` | Quit Mimir |
| `Alt+T` | Cycle through all installed themes |
| `?` | Shortcuts overlay (outside the shell; inside use `Ctrl+G ?`) |
| `Esc` | Close an overlay or leave an input field |

The prefix is `Ctrl+G`. It is held back from the program while Mimir waits for
the key that follows, which is why it is not `Ctrl+W`: that is Neovim's window
prefix, and `Ctrl+A`/`Ctrl+B` belong to screen, tmux and readline. Those keys
reach your shell and Neovim untouched.

| Keys | Action |
| --- | --- |
| `Ctrl+G S` / `Ctrl+G V` | Split horizontally / vertically |
| `Ctrl+G H J K L` | Focus pane left / down / up / right |
| `Ctrl+G Shift+H J K L` | Resize the active pane |
| `Ctrl+G [ / ]` | Scroll history by a page (the wheel works too) |
| `Ctrl+G g` / `Ctrl+G Shift+G` | Oldest / newest line |
| `Ctrl+G N` / `Ctrl+G P` | Next / previous session |
| `Ctrl+G W` | Session switcher |
| `Ctrl+G R` | Rename session |
| `Ctrl+G Q` | Close pane |
| `Ctrl+G ?` | Shortcuts overlay |
| `Ctrl+G Ctrl+G` | Send the prefix key itself to the program |

Anything unknown after the prefix is forwarded to the program instead of being
dropped, and the prefix times out after 1.5 s. Pressing it twice passes the
chord through, so a program that expects the prefix still gets it — with
Neovim, `Ctrl+W Ctrl+W s` splits a window even if you set
`"terminal.prefix": "ctrl+w"` yourself.

### Inside modules

| Keys | Action |
| --- | --- |
| `/` | Focus the filter or search field |
| `j` / `k` | Move through a list |
| `Enter` | Open a file, folder or address |
| `n` | New note (Notes) |
| `e` | Open in your editor (Notes) |
| `o` | Open in Firefox (Browser) |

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
    "prefix": "ctrl+g",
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
    "tabSlots": ["alt+1", "alt+2", "alt+3", "alt+4", "alt+5", "alt+6", "alt+7", "alt+8", "alt+9"]
  },
  "browser": {
    "command": "xdg-open",
    "bookmarks": [
      { "title": "GitHub", "url": "https://github.com" },
      { "title": "YouTube", "url": "https://www.youtube.com" },
      { "title": "Gmail", "url": "https://mail.google.com" },
      { "title": "X", "url": "https://x.com" },
      { "title": "Discord", "url": "https://discord.com/app" },
      { "title": "Reddit", "url": "https://www.reddit.com" },
      { "title": "cheat.sh", "url": "https://cheat.sh" },
      { "title": "w3m", "url": "https://w3m.sourceforge.net" },
      { "title": "Google Drive", "url": "https://drive.google.com" },
      { "title": "Browsh", "url": "https://www.brow.sh" }
    ]
  },
  "editor": { "command": "auto" },
  "notes": { "directory": "auto" },
  "ui": { "targetFps": 30, "theme": "dark", "hintsDismissed": false }
}
```

`ui.theme` is any built-in theme id or a plugin theme id; `Alt+T` cycles the
installed themes and saves the choice. Built-ins include `dark`, `light`, `nord`,
`gruvbox`, `catppuccin`, `tokyo-night`, `solarized-dark`, `solarized-light`,
`dracula`, `rose-pine`, `monokai`, `everforest`, `one-dark`, `ayu`,
`catppuccin-latte`, `github-dark` and `github-light`.
Browser's `command` is used only for the explicit `o` action.

Browser tabs, page history, `sessionStorage` and the shared cookie jar live in
`$XDG_STATE_HOME/mimir/browser.json`, separate from the workspace layout.

`editor.command: "auto"` uses `$EDITOR`, then `nvim`, `vim`, `nano`, `vi` when
Notes hands a file to an editor. Workbench itself runs whatever `nvim` is on
your shell's `PATH`.
`notes.directory: "auto"` is `$XDG_DATA_HOME/mimir/notes`.

When the editor is Neovim or Vim, Mimir applies its bundled near-black neon
theme after loading your configuration, so your init and plugins still run.
The theme lives at `$XDG_DATA_HOME/mimir/editor/mimir.vim`; other editors keep
their own colors.

## Architecture

```
src/app          Shell: state, tab bar, status bar, module layers, overlays
src/core         Config, config checks, chords, keymap, prefix, session registry
src/modules      terminal/ (PTY, layout, emulator view), browser/, files/, network/, movies/, profile/, repos/, and one directory per tab
src/services     process (PTY, /proc), clipboard, config/state stores, browser engine, files, network, movies, profile, repos, integrations
src/types        Shared tab and session types
test/            Unit tests and an in-process UI test
```

- Sessions live in the workspace, not in a tab view, so tab switches preserve
  scrollback and layout.
- Tabs mount on first use. A hidden tab keeps its view and local search state for
  five minutes, then the view is released to stop render work and free memory;
  Workbench stays mounted so its PTYs are never interrupted. Persistent data
  (notes, browser sessions, profiles) is reloaded when the tab mounts again.
- The layout is saved (debounced) and restored on start; `--fresh` skips it.
  Only structure and directories are stored, never command output.
- A single pane draws no border; split panes get titled frames.
- "Active work" is detected from `/proc/<pid>/task/<pid>/children`, ignoring
  zombies, and only when you ask to close something — there is no idle polling.
- The System module samples once a second and only while its tab is visible.
- The Browser engine starts lazily on first use. Its page sessions stay alive
  while Browser is hidden and are persisted when its view sleeps; viewport
  rendering and page timers are pumped only while Browser is visible.
- Quitting, `SIGTERM`, `SIGINT`, `SIGHUP`, or even `SIGKILL` closes every PTY, so
  no shells are left behind.
- Clipboard writes try `wl-copy`, then `xclip`, then OSC 52. Clipboard tools stay
  resident while they own the selection, so Mimir does not wait for them to exit.

## Attention, layouts and themes

- A session that produces output (or rings the bell) while you are looking at
  another tab, or at another pane, gets a marker: `·` for output, `●` for a
  bell. Workbench shows a dot, the status bar counts waiting sessions, and
  the switcher lists them. Opening the pane clears its marker. This is driven by
  the PTY byte stream — no timers, no polling.
- The palette saves the current pane tree and its directories under a name, and
  loads or deletes named layouts. `mimir --layout <name>` starts from one.
- `ui.theme` picks any installed palette; `Alt+T` cycles and persists it.
- Themes are data, not components. The built-ins live in `src/app/theme.ts`;
  extra themes are JSON files in `$XDG_CONFIG_HOME/mimir/themes/`. Each file is
  `{ "id": "ember", "name": "Ember", "dark": true, "colors": { "accent": "#ff8a5c" } }`.
  `colors` may contain any subset of the palette keys (`bg`, `surface`,
  `surfaceSoft`, `fg`, `fgStrong`, `muted`, `dim`, `border`, `borderActive`,
  `accent`, `accentSoft`, `danger`); omitted keys inherit the built-in dark or
  light base selected by `dark`. Files are loaded at startup, and ids that
  collide with a built-in are ignored. `Alt+T` and the command palette include
  every loaded theme.
- The config file is watched; changes apply without a restart.

## Not implemented yet

- Attaching a second Mimir to a running one (layouts are snapshots, not sockets).
- Desktop notifications: badges are in-TUI only.
- Editing notes inside Mimir (they open in your editor) and in-app config editing.
- Per-project configuration files.
- Native text selection, file uploads, drag-and-drop and hover-only menus in the
  Browser viewport. Clicks, wheel scrolling, keyboard input and ordinary forms
  are supported; the reader view remains available for selectable text.
- Inline PDF page rendering and audio playback in Files. PDFs and audio open in
  the system handler with `o`; inline video is limited to MP4/H.264.
- An active internet speed/latency test. Network reports live interface
  throughput and link speed; it does not contact a remote server.
- An in-app catalogue or embedded player for Movies. flix-cli owns the search
  and fzf selection; mpv owns playback in its own window.
- Remote Profile sync, OAuth sign-in and credential storage. Profile inventories
  local metadata and links; authentication stays with each service.
