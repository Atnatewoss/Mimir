---
title: "Movies"
description: "Search with luffy, pick with fzf and play with mpv from Mimir Cinema. Poster browsing, artwork cache, requirements and keys."
---

# Movies

Movies is a launcher around the real luffy flow, not a catalogue or a player.
The section presents it as Mimir Cinema: a poster shelf for discovery, a detail
panel for the selected title, and the same search underneath.

![Mimir Cinema: the poster shelf and the selected title](/shots/movies.svg)

1. Search a title, or browse the Modern, Classics and Television shelves.
2. For a series, choose a season and an episode or range.
3. `Enter` runs luffy in the Movies section's own terminal. The picker does not
   move you to Terminal or occupy one of its panes. luffy uses `fzf` to choose
   the result and **mpv** plays the stream in its own window. Mimir shows a
   startup state, then switches to the interactive picker when luffy writes to
   its PTY. If no output arrives for 15 seconds, it explains that the provider
   may be slow or unreachable while leaving the process available to finish.
4. The picker owns the keyboard while it runs. `Esc` backs out of its menus;
   `Ctrl+Alt+X` (or the `× close` control) closes it and returns to Movies.

## Layout

The header carries the Mimir Cinema mark, the stream-night line and the engine
indicator: `ready` when luffy, fzf and mpv all resolve, otherwise the number
that is missing. The search field sits under it and names what `Enter` will do:
`search` while a query is typed, `find stream` when a shelf title is selected,
and `tools missing` when playback cannot start.

The shelf tabs show each collection with its title count. Below them is the
poster grid, and on a wide terminal the detail panel opens beside it: artwork,
title, year and film or series, the synopsis when one is available, the
`Find stream` action, the `luffy -> fzf -> mpv` line and one dot per tool.

On a narrow terminal the grid takes the full width and a compact summary row
sits under it. On a short terminal the subtitle, synopsis, command preview and
the `Season`/`Episodes` hints are dropped before anything the section needs.

Posters are optional. A title with no artwork gets a drawn typographic tile
with its initials, so the grid never shows a broken image or a placeholder
borrowed from another film.

## Artwork and metadata

luffy resolves streams and exposes no metadata, so the section adds nothing to
the search. Artwork and synopses come from Wikipedia's summary endpoint, are
requested only while Movies is the visible section, and are cached in
`$XDG_CACHE_HOME/mimir/cinema` (one JSON record and one image per title).

- A qualified article (`Dune (film)`, `The Bear (TV series)`) is tried before
  the bare title, so a shared name does not attach the wrong page.
- Disambiguation pages are rejected rather than shown as a plot.
- Only https images with an image content type are cached.
- A missing article is remembered; a network failure is not, so art appears
  when the network returns.
- Nothing here gates playback. If the cache is empty and the network is down,
  the section still searches and plays.

Release year and film/series come from the shelf entry. Duration is not
available from this source and is not invented.

## Keys

| Keys | Action |
| --- | --- |
| `/` | Focus the search field |
| `Enter` | Find a stream for the search or the selected title |
| `j` / `k`, `Down` / `Up` | Move through the grid by row |
| `h` / `l`, `Left` / `Right` | Move through the grid by title |
| `Tab` | Next collection |
| `s` | Toggle TV episode options |
| `Tab` (in a field) | Next field |
| `Esc` | Leave the field or the picker menu |
| `?` | Keyboard shortcuts |
| `Ctrl+Alt+X` | Close luffy and the picker |

Clicking a poster selects it and nothing else; playback needs `Enter` or the
`Find stream` action, so a stray click cannot launch luffy.

## Requirements

| Tool | Install |
| --- | --- |
| `luffy` | download a binary from the luffy releases page |
| `mpv` | `sudo apt install mpv` |
| `fzf` | `sudo apt install fzf` |

Install luffy into a directory on `PATH`:

```sh
curl -fsSL https://github.com/DemonKingSwarn/luffy/releases/latest/download/luffy-linux-amd64 -o ~/.local/bin/luffy
chmod +x ~/.local/bin/luffy
```

The section checks for all three tools and reports exactly what is missing
instead of pretending playback is available. Tools are re-checked whenever the
section becomes active, so installing one does not need a restart.

luffy owns search results, provider selection, and the fzf picker. Provider
availability changes independently of Mimir. If search fails, update luffy
using its [official instructions](https://github.com/DemonKingSwarn/luffy),
then run the same title with `--debug` in Terminal. That output identifies
whether the failure came from the provider, result selection, or playback.
Provider selection lives in `~/.config/luffy/config.yaml`; Mimir does not
download or proxy media. When luffy exits, Mimir shows its exit status and a
short terminal output excerpt instead of silently returning to the shelf.

No other video engine is used, and the section never downloads media itself.
The embedded terminal is a real PTY, disposed when luffy exits or the picker is
closed, so a cancelled search cannot leave a hidden process behind.
