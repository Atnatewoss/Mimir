# Navigation and keys

There are two levels. The top bar holds one tab per kind of work, and `Machine`
opens first because machine state is the ambient view. The left rail exists only
inside `Machine`: System, Processes, Containers and Network. Every other tab gets
the full width.

| Keys | Action |
| --- | --- |
| `Alt+1` … `Alt+9` | Go to a top tab (`Alt+1` is Machine) |
| `[` / `]` | Previous / next machine section |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous top tab |
| `Alt+P` | Command palette (sections, layouts, themes, sessions) |
| `Alt+T` | Cycle themes |
| `Alt+Q` | Quit |
| `?` | This help |
| `Esc` | Close an overlay or leave a field |

Clicking a tab or rail row works too. `Machine` remembers the last machine
section you were on, so returning to it does not reset to System. The machine
sections have no `Alt` slots of their own: the top bar needs all nine, and
brackets are quicker than counting rows. Settings is a top-level tab, not part of
the machine rail.

## Workbench

Workbench is the terminal section: real shells, split panes, and `nvim` from the
shell. There is no separate editor section.

The prefix is **`Ctrl+G`**. It is held back from the program while Mimir waits
for the key that follows.

| Keys | Action |
| --- | --- |
| `Ctrl+N` | New session (split beside the current one) |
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

Pressing the prefix twice passes the chord through. That matters for Neovim: it
uses `Ctrl+W` for window commands, so with a `ctrl+w` prefix `Ctrl+W Ctrl+W s`
still splits a window. The default avoids the question entirely.

Anything unknown after the prefix is forwarded to the program instead of being
dropped, and the prefix times out after 1.5 s.

## Per-section keys

### Notes

| Keys | Action |
| --- | --- |
| `n` | New note |
| `e` / `Enter` | Edit the note in place (text formats) |
| `o` | Open the file in its desktop application |
| `x` | Open the file in `$EDITOR` inside Workbench |
| `Ctrl+S` | Save while editing |
| `Esc` | Leave the editor (unsaved changes are discarded) |
| `j` / `k` | Move through the list |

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
| `/` | Filter |
| `r` | Refresh |

### Settings

| Keys | Action |
| --- | --- |
| `Ctrl+S` | Validate and save the config |
| `r` | Reload the file from disk |

### Browser, Files, Movies, Profile, Repos

Each section lists its keys in the footer and in `?`. The full browser workflow
is in [browser.md](browser.md); Movies is in [movies.md](movies.md).

## Kitty keyboard protocol

Mimir enables the kitty keyboard protocol where the terminal supports it, so
shifted chords arrive distinctly. Without it `Ctrl+Shift+C` is reported as
`Ctrl+C`, which is why the defaults use `Alt+C` and `Alt+W` instead of shifted
letters. `mimir --check-config` warns about chords that need the protocol.
