---
title: "Architecture"
description: "How Mimir is built: the shell, modules, services, PTY sessions, configuration, sampling policy and shutdown."
---

# Architecture

Mimir is a TUI workspace, not a terminal emulator. It owns a renderer, a
workspace of sessions, and one view per section. External programs do the work;
Mimir decides where they run and how their output is shown.

## Layers

```
src/app          Shell: section state, rail, status bar, module layers, overlays
src/core         Config, config checks, chords, keymap, prefix state machine
src/modules      terminal/ (PTY + split layout), browser/, notes/, system/,
                 files/, network/, movies/, profile/, project/, vault/, config/,
                 kanban/
src/services     process (PTY, /proc), config/state stores, web search,
                 files, network, movies, profile, project, vault (bw CLI),
                 kanban, repos (git reads), integrations
src/types        Shared section and session types
test/            Unit tests and in-process UI tests
```

Two contracts keep the layers apart:

- **Modules** receive `ModuleProps` (`active`, `config`, `workspace`, notices)
  and never reach into the shell. A hidden module does no work.
- **Services** are pure data or process adapters. Views call them; they do not
  import views.

## Sections and navigation

`src/types/tab.ts` keeps navigation declarative. Work is the default mode;
Leisure contains Movies. The active mode and each mode's last section are saved
in `$XDG_STATE_HOME/mimir/mode.json`.

- `SECTIONS` - every section id and its label.
- `TOP_TABS` - the mode destinations. Work has Terminal, System, Files, Browser,
  Notes and Tasks. Leisure has Movies. `Alt` slots are numbered within the mode.
- `SYSTEM_TABS` - the views inside System: Overview, Processes, Containers,
  Network and Screen time. They use a compact rail inside the System workspace.
- `TAB_GLYPHS` - one glyph per section, for the rail.

Settings and Identities are sections but not destinations: they are absent from
`TOP_TABS`, and the palette is the way in (`Ctrl+,` also opens Settings). `src/app/App.tsx` owns the active section
and remembers the last System view so System returns to it.
`src/app/layout/Workspace.tsx` mounts a section on first use, keeps it for five
minutes after you leave, then releases its view to free memory. Terminal is
always mounted so its PTYs are never interrupted.

The top bar keeps mode and section navigation compact at every width. Session
switching stays in the palette and session overlay, leaving the workspace free
of a persistent sidebar. Keyboard shortcuts work at every width.

`src/services/project/` holds the Current Project: the selected directory, a
short recent list, and resolution of a bare name or path. It is context, not a
section - `ProjectPicker` and `ProjectPanel` are overlays, and new shells take
their cwd from it. Tasks is a Work section; `VaultPanel` and `ProjectPanel`
remain overlays. Repository facts
come from the read-only git adapters in `src/services/repos/repos.ts`.

`src/services/vault/` and `src/modules/vault/` are the Bitwarden integration and
nothing else: the `bw` CLI is the only boundary, the session key lives in the
service module's memory, and the panel is palette-only. It stores no state and
has no config, so removing the module leaves the rest of the workspace
untouched.

Mounted is not the same as listening. A hidden view keeps its state, but its
keyboard and resize subscriptions are gated on `active` by
`src/app/modules/hooks.ts`. Without that gate every visited section leaves a
listener on the renderer and Node reports an emitter leak at the tenth.

## Sessions live outside views

A pane is a viewport; a session is a PTY. `TerminalWorkspace` owns both, so
switching sections never stops a shell or loses scrollback. `TerminalSession`
pipes bytes between the PTY and OpenTUI's embedded terminal renderable, reads
the live working directory from `/proc/<pid>/cwd`, and disposes the process
group on exit.

"Active work" is read from `/proc/<pid>/task/<pid>/children`, ignoring zombies,
and only when a close is requested. There is no idle polling.

## Configuration and state

| File | Purpose | Mode |
| --- | --- | --- |
| `$XDG_CONFIG_HOME/mimir/config.json` | User configuration | 0600 |
| `$XDG_CONFIG_HOME/mimir/themes/*.json` | Theme plugins | 0644 |
| `$XDG_CONFIG_HOME/mimir/profiles.json` | Account metadata | 0600 |
| `$XDG_CONFIG_HOME/mimir/repos.json` | Local project parent | 0600 |
| `$XDG_CONFIG_HOME/mimir/weather.json` | Weather location | 0600 |
| `$XDG_DATA_HOME/mimir/notes/` | Notes and documents | user default |
| `$XDG_STATE_HOME/mimir/sessions.json` | Saved pane layout | user default |
| `$XDG_STATE_HOME/mimir/mode.json` | Current mode and each mode's last section | 0600 |
| `$XDG_STATE_HOME/mimir/layouts.json` | Named layouts | user default |
| `$XDG_STATE_HOME/mimir/project.json` | Current project and recent projects | user default |
| `$XDG_STATE_HOME/mimir/screentime.json` | Seconds per section, 30 days | user default |
| `$XDG_STATE_HOME/mimir/kanban.json` | Local tasks, statuses, priorities, dates, projects, details and tags | 0600 |
| `$XDG_STATE_HOME/mimir/error.log` | Renderer and section failures | 0600 |

Config and application state are written to a temporary file and renamed, so a
crash mid-save leaves the previous file usable. A corrupt config is reported and
kept for manual repair rather than overwritten with defaults.

The config file is watched at the directory level (editors save by renaming), so
an edit applies without a restart. Running shells keep their environment; new
sessions and new views use the new values.

## Sampling policy

Nothing polls in the background:

- System samples once a second only while visible; the top-task preview samples
  every three seconds.
- Processes samples every two seconds only while visible and needs two samples
  before CPU shares are meaningful.
- Containers lists containers and samples `docker stats` every four seconds
  while visible; logs follow the selection every three seconds.
- Network samples once a second only while visible.
- Weather is fetched while System is visible and a location is set, cached for
  ten minutes. With no location Mimir makes no request.
- Browser makes a request only after the user submits a search.

## Shutdown

Quitting, `SIGTERM`, `SIGINT`, `SIGHUP` - and renderer destruction on `SIGKILL`
of the parent - closes every PTY process group, persists the layout, and
restores the terminal. No shells are left behind.

A section that throws is replaced by a small fallback inside its own layer, so
the rest of the workspace stays usable; switching away and back retries it. An
uncaught exception is written to `error.log` and then takes the normal shutdown
path. A rejected promise is logged without stopping the app.

## Adding a section

1. Add the id to `TabId` and a `SECTIONS` entry in `src/types/tab.ts`.
2. Put it in `TOP_TABS`, or in `SYSTEM_TABS` if it belongs with the machine
   views, and give it a glyph.
3. Add a view under `src/modules/<section>/` that accepts `ModuleProps`.
4. Mount it in `Workspace.tsx` behind a `Layer` and use the gated module hooks.
5. Add a command-palette entry if it needs one, and extend the help overlay.

`Alt` slots are assigned to the visible destinations in the current mode;
System views cycle with `[` / `]`, and Settings stays off the bar. Integrations
that do not need a permanent destination belong in the palette.
