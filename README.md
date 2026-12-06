# Mimir

A keyboard-first terminal workspace for Linux: real shells, the state of the
machine in the first thing you see, and one top bar for everything else.

![Mimir showing System: the Machine rail, green/yellow health meters, device details, top tasks and weather](docs/images/mimir.png)

Mimir is a **TUI workspace, not a terminal emulator**. It orchestrates tools you
already use — shells and Neovim run in real PTYs, mpv plays video in its own
window, documents open in their own applications. The browser is the exception
with its own in-process engine, and Firefox is always opt-in.

## Why it is shaped this way

- **Two levels, not a wall of tabs.** The top bar has one tab per kind of work
  and `Machine` opens first. The rail appears only there, for System, Processes,
  Containers and Network, so the machine tools share one place and every other
  section gets the full width.
- **Health is a color with a number.** Green is normal, yellow wants a glance,
  orange is busy, red needs attention — with the same thresholds for every theme,
  and the value and bar always visible so color is never the only signal.
- **Notes are files, editing is in place.** Markdown and text open in an editor
  inside Mimir; PDFs, Word documents, drawings and images keep their bytes and
  open in their real application. Dates read `Oct 20, 2026`.
- **Settings are a document.** The config editor shows the file as it is, warns
  about problems, validates before writing, and the app reloads without a
  restart.

## Sections

| Section | What it is |
| --- | --- |
| System | `/proc`, `/sys`, `statfs`: health, device, load, top tasks, disks, weather |
| Processes | Read-only task table with live CPU shares, sorting and filtering |
| Containers | Docker control room: state, CPU/memory, logs, start/stop/pause/restart/remove, exec; `l` opens lazydocker for resources |
| Network | Interfaces, addresses, route, DNS, live throughput |
| Settings | In-app config editor with validation |
| Workbench | Real PTYs: splits, sessions, scrollback, Neovim |
| Files | Real filesystem with inline image and MP4/H.264 previews |
| Repos | Local checkouts and GitHub repos, recent first |
| Browser | In-process engine, grouped bookmarks, reader and interactive views |
| Notes | Markdown, text, documents, drawings and images |
| Movies | flix-cli search, fzf picker, mpv playback |
| Profile | Local account and AI-model inventory, metadata only |

Deeper notes live in [docs/](docs/): [architecture](docs/architecture.md) ·
[navigation and keys](docs/navigation.md) · [configuration](docs/configuration.md) ·
[system](docs/system.md) · [containers](docs/containers.md) · [notes](docs/notes.md) · [browser](docs/browser.md) ·
[files](docs/files.md) · [movies](docs/movies.md) · [repos](docs/repos.md) ·
[profile](docs/profile.md) · [themes](docs/themes.md).

## Requirements

- Linux (process and system probes read `/proc` and `/sys`)
- Bun 1.4 or newer
- A shell (`zsh`, `bash` or `sh`)
- Optional: Neovim; `xdg-open` for explicit desktop handoffs; `flix-cli` + `mpv`
  + `fzf` for Movies; `lazydocker` for images, volumes, networks and Compose
  projects (builds stay with `docker compose`); `git`, `gh`, Thunderbird or
  Ollama for Repos and Profile detections. Missing tools are reported where
  they are used, never faked.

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

Mimir creates `$XDG_CONFIG_HOME/mimir/config.json` on first start and keeps
workspace state under `$XDG_STATE_HOME/mimir/`. See
[architecture.md](docs/architecture.md#configuration-and-state) for the full
storage map.

## Keys, in one screen

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+9` | Go to a top tab (`Alt+1` is Machine) |
| `[` / `]` | Next / previous machine section |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous top tab |
| `Alt+P` | Command palette |
| `Alt+T` | Cycle themes |
| `Alt+Q` | Quit |
| `?` | Shortcuts overlay |
| `Ctrl+G` | Terminal prefix, then `S`/`V` split, `H J K L` focus |

Workbench, per-section keys and the kitty-protocol caveats are in
[navigation.md](docs/navigation.md).

## Configuration

`config.json` is JSON and the Settings section edits it in place. Missing or
invalid keys fall back to defaults, unknown keys are preserved, and the file is
watched so changes apply without a restart.

The full shape, validation rules and notes-directory options are in
[configuration.md](docs/configuration.md); palettes and theme plugins are in
[themes.md](docs/themes.md).

## Contributing

Bug reports, focused patches and new sections are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) for the layout, commands and commit style.

## Not implemented

- Attaching a second Mimir to a running one (layouts are snapshots, not sockets).
- Desktop notifications; attention markers are in-TUI only.
- Per-project configuration files.
- Native text selection, uploads, drag-and-drop in the Browser viewport; reader
  view remains the selectable text path.
- Inline PDF rendering and audio playback in Files.
- An internet speed/latency test; Network reports live interface counters.
- Built-in image, volume, network, Compose and build management. Containers
  covers the inspect-and-poke loop; `l` opens lazydocker for the rest, and
  declarative Compose work stays with `docker compose`.
- Remote Profile sync or credential storage; authentication stays with each
  service.

## License

MIT — see [LICENSE](LICENSE).
