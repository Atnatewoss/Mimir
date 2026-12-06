# Architecture

Mimir is a TUI workspace, not a terminal emulator. It owns a renderer, a
workspace of sessions, and one view per section. External programs do the work;
Mimir decides where they run and how their output is shown.

## Layers

```
src/app          Shell: section state, rail, status bar, module layers, overlays
src/core         Config, config checks, chords, keymap, prefix state machine
src/modules      terminal/ (PTY + split layout), browser/, notes/, system/,
                 files/, network/, movies/, profile/, repos/, config/
src/services     process (PTY, /proc), config/state stores, browser engine,
                 files, network, movies, profile, repos, integrations
src/types        Shared section and session types
test/            Unit tests and in-process UI tests
```

Two contracts keep the layers apart:

- **Modules** receive `ModuleProps` (`active`, `config`, `workspace`, notices)
  and never reach into the shell. A hidden module does no work.
- **Services** are pure data or process adapters. Views call them; they do not
  import views.

## Sections and the rail

`src/types/tab.ts` keeps navigation declarative:

- `SECTIONS` — every section id and its label.
- `TOP_TABS` — the top bar order used by `Alt+1…9` slots. `Machine` is a group,
  and existing shortcuts keep pointing at the same tabs when new ones are added.
- `MACHINE_TABS` — the sections under `Machine`: System, Processes, Containers
  and Network. They share the left rail instead of taking top-bar slots.
- `TAB_GLYPHS` — one glyph per section, for the rail and compact top bar.

`src/app/App.tsx` owns the active section and remembers the last machine section
so `Machine` returns to it. `src/app/layout/Workspace.tsx` mounts a section on
first use, keeps it for five minutes after you leave, then releases its view to
free memory. Workbench is always mounted so its PTYs are never interrupted.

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
| `$XDG_CONFIG_HOME/mimir/config.json` | User configuration | 0644 |
| `$XDG_CONFIG_HOME/mimir/themes/*.json` | Theme plugins | 0644 |
| `$XDG_CONFIG_HOME/mimir/profiles.json` | Account metadata | 0600 |
| `$XDG_DATA_HOME/mimir/notes/` | Notes and documents | user default |
| `$XDG_STATE_HOME/mimir/sessions.json` | Saved pane layout | user default |
| `$XDG_STATE_HOME/mimir/layouts.json` | Named layouts | user default |
| `$XDG_STATE_HOME/mimir/browser.json` | Tabs, history, cookies | 0600 |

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
- Weather is fetched while System is visible, cached for ten minutes.
- Browser starts its engine lazily and pumps page timers only while visible.

## Shutdown

Quitting, `SIGTERM`, `SIGINT`, `SIGHUP` — and renderer destruction on `SIGKILL`
of the parent — closes every PTY process group, persists the layout, and
restores the terminal. No shells are left behind.

## Adding a section

1. Add the id to `TabId` and a `SECTIONS` entry in `src/types/tab.ts`.
2. Put it in `TOP_TABS`, or in `MACHINE_TABS` if it belongs with the machine
   tools, and give it a glyph.
3. Add a view under `src/modules/<section>/` that accepts `ModuleProps`.
4. Mount it in `Workspace.tsx` behind a `Layer` and use the gated module hooks.
5. Add a command-palette entry if it needs one, and extend the help overlay.

`Alt` slots stop at nine; machine sections cycle with `[` / `]`, and any extra
section is reachable from `Ctrl+Tab` and the palette. That keeps the shortcut set
honest instead of inventing chords that silently do nothing.
