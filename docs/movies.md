# Movies

Movies is a launcher around the real flix-cli flow, not a catalogue or a player.

1. Search a title, or start from the Modern, Classics and Television shelves.
2. For a series, choose a season and an episode or range.
3. `Enter` runs flix-cli in the Movies section's own terminal - the picker does
   not move you to Terminal or occupy one of its panes. Its `fzf` picker chooses
   the result and **mpv** plays the stream in its own window. The pane shows a
   starting state until flix-cli writes its first output.
4. The picker owns the keyboard while it runs. `Esc` backs out of its menus;
   `Ctrl+Alt+X` (or the `× close` control) closes it and returns to Movies.

## Requirements

| Tool | Install |
| --- | --- |
| `flix-cli` | `pipx install flix-cli` |
| `mpv` | `sudo apt install mpv` |
| `fzf` | `sudo apt install fzf` |

The section checks for all three and reports exactly what is missing instead of
pretending playback is available. Tools are re-checked whenever the section
becomes active, so installing one does not need a restart.

flix-cli's upstream README marks the project as discontinued in favour of luffy;
Mimir keeps the integration because flix-cli is the tool this project targets.
If the pane stays on “starting flix-cli…”, the picker has not produced output:
check network access to its provider or run `flix-cli` directly. Mimir does not
download or proxy media.

No other video engine is used, and the section never downloads media itself.
The embedded terminal is a real PTY, disposed when flix-cli exits or the picker
is closed, so a cancelled search cannot leave a hidden process behind.
