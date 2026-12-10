<table cellpadding="12" cellspacing="0">
  <tr>
    <td width="150" align="center" valign="middle">
      <img src="docs/images/logo-badge.png" width="112" height="112" alt="Mimir logo">
    </td>
    <td valign="middle">
      <h1>Mimir</h1>
      <p>A keyboard-first workspace for Linux: real shells, focused tools, and session context in one calm place.</p>
    </td>
  </tr>
</table>

![Mimir showing System: its rail, green/yellow health meters, device details, top tasks and weather](docs/images/mimir.png)

Mimir is a **TUI workspace, not a terminal emulator**. It orchestrates tools you
already use: shells and Neovim run in real PTYs, mpv plays video in its own
window, documents open in their own applications. Browser search results open
in the desktop browser already installed on your system.

## Why it is shaped this way

- **Navigation stays out of the way.** Work and Leisure, their sections, and
  session switching live in a compact top bar and palette. There is no persistent
  sidebar; the workspace keeps the terminal canvas open.
- **Two modes, one workspace.** Work contains the developer tools. Leisure
  contains Movies and future downtime features. Each mode remembers its last
  section; the palette only offers actions for the mode that is open.
- **Health is a color with a number.** Green is normal, yellow wants a glance,
  orange is busy, red needs attention, with the same thresholds for every theme,
  and the value and bar always visible so color is never the only signal.
- **Notes are files, editing is in place.** Markdown and text open in an editor
  inside Mimir; PDFs, Word documents, drawings and images keep their bytes and
  open in their real application. Dates read `Oct 20, 2026`.
- **Settings are a document.** The config editor shows the file as it is, warns
  about problems, validates before writing, and the app reloads without a
  restart.
- **The default interface is monochrome.** Rounded surfaces and quiet contrast
  make active sections clear without keeping a navigation sidebar on screen.

## Sections

| Section | What it is |
| --- | --- |
| Terminal | Real PTYs: splits, sessions, scrollback, Neovim |
| System | `/proc`, `/sys`, `statfs`: health, device, load, top tasks, disks, weather |
| System · Processes | Read-only task table with live CPU shares, sorting and filtering |
| System · Containers | Docker control room: state, CPU/memory, logs, start/stop/pause/restart/remove, exec; `l` opens lazydocker for resources |
| System · Network | Interfaces, addresses, route, DNS, live throughput |
| Files | Real filesystem with inline image and MP4/H.264 previews |
| Browser | Work mode: compact web search, bookmarks and browser handoff |
| Notes | Markdown, text, documents, drawings and images |
| Tasks | Work mode: searchable board and list with priorities, dates, projects and details |
| Movies | Leisure mode: luffy search, fzf picker, mpv playback |
| Identities | Local account and AI-model inventory, metadata only (palette only) |
| Settings | In-app config editor with validation (`Ctrl+,`, palette only) |

Work is the default mode. Switch to Leisure from the mode control in the top
bar or the command palette. The selected mode and each mode's last section are
saved in `$XDG_STATE_HOME/mimir/mode.json`.

Identities and Settings have no top-bar slot: the palette opens them. The
**Current Project** is context rather than a section: the palette switches
it, `mimir project` sets it, new shells start in it, and the project panel shows
branch, working diff and pull requests. There is no Repos tab and no Git client.

The **Vault** is palette-only: a Bitwarden view over `bw` that unlocks, searches,
copies one field at a time and locks. It has no tab, no setting and no file: the
session key stays in memory and secrets are never rendered or stored. A
`BW_SESSION` inherited from the shell is read-only for Mimir: it is never locked
or rotated by an unlock.

Deeper notes live on the docs site at
[mimir.atnatewos.dev/docs](https://mimir.atnatewos.dev/docs):
[architecture](https://mimir.atnatewos.dev/docs/architecture) ·
[navigation and keys](https://mimir.atnatewos.dev/docs/navigation) ·
[configuration](https://mimir.atnatewos.dev/docs/configuration) ·
[system](https://mimir.atnatewos.dev/docs/system) ·
[containers](https://mimir.atnatewos.dev/docs/containers) ·
[notes](https://mimir.atnatewos.dev/docs/notes) ·
[browser](https://mimir.atnatewos.dev/docs/browser) ·
[files](https://mimir.atnatewos.dev/docs/files) ·
[movies](https://mimir.atnatewos.dev/docs/movies) ·
[project](https://mimir.atnatewos.dev/docs/project) ·
[vault](https://mimir.atnatewos.dev/docs/vault) ·
[identities](https://mimir.atnatewos.dev/docs/profile) ·
[themes](https://mimir.atnatewos.dev/docs/themes) ·
[network and privacy](https://mimir.atnatewos.dev/docs/privacy).

## Requirements

- Linux (process and system probes read `/proc` and `/sys`)
- Bun 1.4 or newer
- A shell (`zsh`, `bash` or `sh`)
- Optional: Neovim; `xdg-open` for explicit desktop handoffs; `luffy` + `mpv`
  + `fzf` for Movies; `lazydocker` for images, volumes, networks and Compose
  projects (builds stay with `docker compose`); `git` and `gh` for project
  inspection; the Bitwarden CLI (`bw`) for Vault; Thunderbird or Ollama for
  Identities detections. Missing tools are reported where they are used, never
  faked.

## Install

Tagged releases publish a standalone Linux x64 binary and a SHA-256 checksum:

```sh
curl -LO https://github.com/Atnatewoss/Mimir/releases/latest/download/mimir-linux-x64
curl -LO https://github.com/Atnatewoss/Mimir/releases/latest/download/mimir-linux-x64.sha256
sha256sum -c mimir-linux-x64.sha256
chmod +x mimir-linux-x64
./mimir-linux-x64
```

The compiled binary is about 150 MB because Bun embeds the runtime and the
Browser WASM modules. Building from source is below.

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
mimir --version        # print the version
mimir project mimir    # select a project; new shells start there
mimir project          # print the current project
mimir --help
```

Mimir creates `$XDG_CONFIG_HOME/mimir/config.json` on first start and keeps
workspace state under `$XDG_STATE_HOME/mimir/`. See
[the architecture page](https://mimir.atnatewos.dev/docs/architecture#configuration-and-state)
for the full storage map.

## Keys, in one screen

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+6` | Go to a section in the current mode (`Alt+1` is first) |
| `[` / `]` | Next / previous System view |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous top tab |
| `Alt+N` | New session beside the current one |
| `Alt+P` | Command palette (actions, sections, identities, projects) |
| `Ctrl+,` | Settings |
| `Alt+T` | Cycle themes |
| `Alt+Q` | Quit |
| `?` | Shortcuts overlay |
| `Ctrl+G` | Terminal prefix, then `S`/`V` split, `H J K L` focus |

Terminal, per-section keys and the kitty-protocol caveats are in
[Navigation and keys](https://mimir.atnatewos.dev/docs/navigation). Project
selection and the project panel are in
[Project](https://mimir.atnatewos.dev/docs/project).

## Configuration

`config.json` is JSON and the Settings section edits it in place. Missing or
invalid keys fall back to defaults, unknown keys are preserved, and the file is
watched so changes apply without a restart.

The full shape, validation rules and notes-directory options are in
[Configuration](https://mimir.atnatewos.dev/docs/configuration); palettes and
theme plugins are in [Themes](https://mimir.atnatewos.dev/docs/themes).

## Contributing

Bug reports, focused patches and new sections are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) for the layout, commands and commit style.

## Not implemented

- Attaching a second Mimir to a running one (layouts are snapshots, not sockets).
- Desktop notifications; attention markers are in-TUI only.
- Per-project configuration files.
- Embedded web pages, cookies and browser history; Browser is a search and
  desktop-browser handoff surface.
- Inline PDF rendering and audio playback in Files.
- An internet speed/latency test; Network reports live interface counters.
- Built-in image, volume, network, Compose and build management. Containers
  covers the inspect-and-poke loop; `l` opens lazydocker for the rest, and
  declarative Compose work stays with `docker compose`.
- Remote Identities sync or credential storage; authentication stays with each
  service.

## License

MIT, see [LICENSE](LICENSE).
