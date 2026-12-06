# Movies

Movies is a launcher around the real flix-cli flow, not a catalogue or a player.

1. Search a title, or start from the Modern, Classics and Television shelves.
2. For a series, choose a season and an episode or range.
3. `Enter` runs flix-cli in a terminal pane; its `fzf` picker chooses the
   result and **mpv** plays the stream in its own window.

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

No other video engine is used, and the section never downloads media itself.
