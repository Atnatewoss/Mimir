---
title: "Movies"
description: "Search with luffy, pick with fzf and play with mpv in Mimir's Movies section. Requirements, keys and troubleshooting."
---

# Movies

Movies is a launcher around the real luffy flow, not a catalogue or a player.

1. Search a title, or start from the Modern, Classics and Television shelves.
2. For a series, choose a season and an episode or range.
3. `Enter` runs luffy in the Movies section's own terminal. The picker does not
   move you to Terminal or occupy one of its panes. luffy uses `fzf` to choose
   the result and **mpv** plays the stream in its own window. The pane shows a
   starting state until luffy writes its first output.
4. The picker owns the keyboard while it runs. `Esc` backs out of its menus;
   `Ctrl+Alt+X` (or the `× close` control) closes it and returns to Movies.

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

The v1.2.1 release predates the October 2026 provider change: its default
Videasy host (`db.videasy.net`) no longer resolves, so a search picks a result
and then exits with a DNS error. Until a newer release is published, build
master with Go 1.26 (`go build .`) so playback uses the Cinejoy provider.

The section checks for all three tools and reports exactly what is missing
instead of pretending playback is available. Tools are re-checked whenever the
section becomes active, so installing one does not need a restart.

luffy is the maintained successor to flix-cli. It searches through its
configured provider, so a reachable provider is still required. If the pane
stays on "starting luffy...", the picker has not produced output: check network
access or run `luffy` directly. Provider selection lives in
`~/.config/luffy/config.yaml`; Mimir does not download or proxy media.

No other video engine is used, and the section never downloads media itself.
The embedded terminal is a real PTY, disposed when luffy exits or the picker is
closed, so a cancelled search cannot leave a hidden process behind.

## Playback opens but there is no picture or sound

mpv plays the stream in its own window using the system default audio sink. If
a stream is playing but you cannot hear it, check the desktop volume and output
device first:

```sh
pactl get-default-sink
pactl get-sink-mute @DEFAULT_SINK@
pactl get-sink-volume @DEFAULT_SINK@
```

Unmute the sink and raise the volume with `pactl set-sink-mute @DEFAULT_SINK@ 0`
and `pactl set-sink-volume @DEFAULT_SINK@ 60%`. If you hear audio but see no
video, the mpv window is behind another window; bring it to the front.
