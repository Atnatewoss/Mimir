---
title: "Navigation and keys"
description: "Every Mimir chord: top tabs, System views, the Terminal prefix, splits, panes, per-section keys and kitty protocol notes."
---

# Navigation and keys

Mimir has two modes. **Work** is the default and contains Terminal, System,
Files, Notes and Tasks. **Leisure** contains Movies. A compact top bar
holds the mode switch and current mode's sections at every terminal width. The
command palette also changes modes and switches sessions. Each mode remembers
its last section, and the palette only lists actions for the current mode.
Settings and Help remain available in both.

Mimir uses the terminal emulator's selected font for text and a small image for
its wordmark. The default palette is monochrome, with rounded borders and subtle
contrast to mark active controls.

| Keys | Action |
| --- | --- |
| `Alt+1` to `Alt+5` | Go to a Work section (`Alt+1` is first); Leisure has Movies on `Alt+1` |
| `[` / `]` | Move between the current section's views |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous top tab |
| `Alt+P` | Command palette (actions, vault, sections, identities, projects, layouts, themes, sessions) |
| `Ctrl+,` | Settings |
| `Alt+T` | Cycle themes |
| `Alt+K` | Daily note: open or minimize |
| `Alt+F` | Focus timer: open or minimize |
| `Alt+0` | Focus timer: start, pause, resume |
| `Alt+]` / `Alt+R` | Focus timer: skip to the next session / reset |
| `Alt+Q` | Quit |
| `?` | This help |
| `Esc` | Close an overlay or leave a field |

`?` shows global keys and keys for the current mode. The list scrolls with the
arrows, `PgUp`/`PgDn` or the wheel.

Clicking a top-bar tab works too. The same brackets move through System views,
Notes spaces, and the Tasks Board/List. `System` remembers its last view, so
returning to it does not reset to Overview. `j` / `k` moves within lists.

Settings is global configuration, not a destination. It has no top-bar slot; it
opens with `Ctrl+,` or from the palette and shows a quiet `⚙ settings` marker
while it is open.

## Work mode panels

The daily note and focus timer are floating panels in Work mode. Their chords
are global within Work and are swallowed before they reach a shell.

| Keys | Action |
| --- | --- |
| `Alt+K` | Open or minimize the daily note |
| `Ctrl+S` | Write the daily note now (it also auto-saves) |
| `Alt+F` | Open or minimize the focus timer |
| `Alt+0` | Start, pause or resume the session |
| `Alt+]` | Skip to the next session |
| `Alt+R` | Reset to a fresh focus session |

Start, skip and reset open the panel if it was minimized, so the change is
visible. The panel buttons do the same three things with the mouse, and the
`Focus` / `Break` rows adjust the durations.

## Terminal

Terminal is the shell section: real PTYs, split panes, and `nvim` from the shell.
There is no separate editor section.

New shells start in the Current Project when one is selected; existing shells keep
their own working directory. The project name, branch and dirty marker sit at the
right of the top bar.

The prefix is **`Ctrl+G`**. It is held back from the program while Mimir waits
for the key that follows.

New sessions use `Alt+N`, not `Ctrl+N`: shells use `Ctrl+N` for next history and
Neovim uses `Ctrl-\` followed by `Ctrl+N` to leave terminal mode. A global
`Ctrl+N` would take both.

| Keys | Action |
| --- | --- |
| `Alt+N` | New session (split beside the current one) |
| `Alt+W` | Close the session |
| `Alt+C` | Copy the mouse selection |
| `Alt+S` | Session switcher |
| `Ctrl+G S` / `Ctrl+G V` | Split horizontally / vertically |
| `Ctrl+G H J K L` | Focus pane |
| `Ctrl+G Shift+H J K L` | Resize pane |
| `Ctrl+G [ / ]` | Scroll history by a page |
| `Ctrl+G g` / `Ctrl+G Shift+G` | Oldest / newest line |
| `Ctrl+G N` / `Ctrl+G P` | Next / previous session |
| `Ctrl+G W` / `Ctrl+G R` / `Ctrl+G Q` | Switcher / rename / close pane |
| `Ctrl+G Ctrl+G` | Send the prefix key itself to the program |

Selecting text with the mouse copies it as soon as the drag ends, and a right
click copies the current selection, so `Alt+C` is only needed for a selection
made without the mouse.

Pressing the prefix twice passes the chord through. That matters for Neovim: it
uses `Ctrl+W` for window commands, so with a `ctrl+w` prefix `Ctrl+W Ctrl+W s`
still splits a window. The default avoids the question entirely.

Anything unknown after the prefix is forwarded to the program instead of being
dropped, and the prefix times out after 1.5 s.

## Project

A project is a working directory, usually a Git checkout. It is context, not a
section: there is no Project tab.

| Keys | Action |
| --- | --- |
| Palette → `Project: switch…` | Pick a recent project, a checkout below the local parent, or type a path |
| Palette → `Project: status, diff, pull requests` | Open the project panel |
| Panel `o` / `Enter` | Copy the repository URL |
| Panel `p` / `d` / `f` | Pull requests / working-tree diff / copy fork URL |
| Panel `y` / `c` | Copy the path / clone URL |
| Panel `r` | Read git status again |
| Panel `Esc` | Back one level, then close |

The panel is read-only. Mimir never clones, fetches, commits or pushes.

## Vault

Bitwarden is palette-only: there is no Vault tab or `Alt` slot. Open it with
`Alt+P` → `Vault: Bitwarden secrets…`.

| Keys | Action |
| --- | --- |
| Type, then `Enter` | Enter the master password and unlock |
| `j` / `k` | Move through items |
| `Enter` / `u` / `t` | Copy password / username / TOTP code |
| `/` | Filter by name, username or host |
| `r` | Reload items |
| `l` | Lock a session Mimir created (never an inherited `BW_SESSION`) |
| `Esc` | Back to the list, then close (close does not lock) |

Secrets are copied, never shown or saved. The session key stays in memory. If
`BW_SESSION` came from the shell, Mimir treats it as read-only and never unlocks
or locks it. See [Vault](/docs/vault).

## Per-section keys

### Notes

Notes has Personal and Work notebooks. The first visit asks for an existing
folder, which is read in place as Personal; Work is a separate plain folder.
The day, week, quarter, attendance and meeting pages are an optional Work
template. The full workflow is in [Notes](/docs/notes).

| Keys | Action |
| --- | --- |
| `[` / `]` | Personal / Work |
| `d` | Create today's journal note in Personal |
| `t` / `a` / `m` | Today / Attendance / Meetings when the Work planner is enabled |
| `j` / `k` / `g` / `Shift+G` | Move, first, last |
| `e` / `Enter` | Edit the selected entry in place |
| `n` | New note |
| `i` / `o`, `Shift+I` / `Shift+O` | Clock in or out now, or at a time you type (Work timesheet) |
| `,` / `.` | Previous / next month, week or meeting in the planner |
| `l` | Copy the note's first link |
| `Shift+P` | Set the Personal password |
| `o` / `x` | Open the file in its app / in `$EDITOR` |
| `Ctrl+S` | Save while editing |
| `Esc` | Leave the editor (unsaved changes are discarded) |

### System

| Keys | Action |
| --- | --- |
| `l` | Set the weather location |
| `p` / `n` | Jump to Processes / Network |
| `r` | Refresh machine details and weather |

### Processes

| Keys | Action |
| --- | --- |
| `j` / `k` | Move |
| `s` | Cycle sort: CPU, memory, name, PID |
| `/` | Filter by name, command, PID or user |
| `r` | Sample again |

The table is read-only. Mimir never sends signals; use the shell for that.

### Containers

| Keys | Action |
| --- | --- |
| `j` / `k` | Move |
| `a` | All containers / running only |
| `s` | Start or stop the selected container |
| `p` | Pause or resume |
| `R` | Restart |
| `x` | Remove a stopped container (asks first) |
| `e` | Open a shell inside the container |
| `l` | lazydocker: images, volumes, networks, Compose projects |
| `/` | Filter |
| `r` | Refresh |

### Settings

| Keys | Action |
| --- | --- |
| `Ctrl+S` | Validate and save the config |
| `r` | Reload the file from disk |

### Files and Movies

Identities is a section without a top-bar slot: `Alt+P` then `Identities` opens
it. Each section lists its keys in the footer and in `?`. Movies is in
[Movies](/docs/movies); project inspection is in [Project](/docs/project); the
Bitwarden panel is in [Vault](/docs/vault).

## Kitty keyboard protocol

Mimir enables the kitty keyboard protocol where the terminal supports it, so
shifted chords arrive distinctly. Without it `Ctrl+Shift+C` is reported as
`Ctrl+C`, which is why the defaults use `Alt+C` and `Alt+W` instead of shifted
letters. `mimir --check-config` warns about chords that need the protocol.
