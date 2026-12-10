---
title: "Configuration"
description: "The config.json shape, defaults, validation rules, notes directory and browser bookmark options for Mimir."
---

# Configuration

Mimir reads one JSON file. Settings can be edited in **Settings** (`Ctrl+,`; the
in-app editor validates before writing) or in any editor - the file is watched,
so the running app picks up changes without a restart.

```
$XDG_CONFIG_HOME/mimir/config.json
```

`mimir --check-config` prints the same warnings the Settings view shows, without
starting the UI. Unknown keys are ignored and kept, so a newer Mimir never
deletes a key it does not understand.

## Full shape

```json
{
  "terminal": {
    "shell": "auto",
    "args": ["-l"],
    "prefix": "ctrl+g",
    "scrollbackBytes": 1000000,
    "confirmOnActiveWork": true
  },
  "keyboard": {
    "nextTab": "ctrl+tab",
    "prevTab": "ctrl+shift+tab",
    "newSession": "alt+n",
    "closeSession": "alt+w",
    "copySelection": "alt+c",
    "quit": "alt+q",
    "help": "?",
    "sessionSwitcher": "alt+s",
    "commandPalette": "alt+p",
    "toggleTheme": "alt+t",
    "settings": "ctrl+,",
    "stickyNote": "alt+k",
    "focusTimer": "alt+f",
    "timerToggle": "alt+0",
    "timerSkip": "alt+]",
    "timerReset": "alt+r",
    "tabSlots": ["alt+1", "alt+2", "alt+3", "alt+4",
                 "alt+5", "alt+6"]
  },
  "browser": {
    "command": "xdg-open",
    "shortcuts": [],
    "faviconFallback": true,
    "bookmarks": [
      { "title": "ChatGPT", "url": "https://chatgpt.com", "group": "AI" }
    ]
  },
  "editor": { "command": "auto" },
  "notes": {
    "directory": "auto",
    "personal": { "directory": "auto" },
    "work": {
      "directory": "auto",
      "monthlyHours": 160,
      "meetings": [
        { "title": "Team sync", "days": ["mon", "fri"],
          "start": "07:00", "end": "08:00" },
        { "title": "Daily standup",
          "days": ["mon", "tue", "wed", "thu", "fri"],
          "start": "13:30", "end": "13:45" }
      ]
    }
  },
  "stickyNote": { "directory": "auto" },
  "timer": { "focusDuration": 25, "breakDuration": 5 },
  "ui": { "targetFps": 30, "theme": "dark", "hintsDismissed": false }
}
```

## Sections

| Key | Meaning |
| --- | --- |
| `terminal.shell` | `auto` uses `$SHELL`, then `bash`. Any path works. |
| `terminal.args` | Arguments for new shells. Default is a login shell so `PATH` is what you expect. |
| `terminal.prefix` | Chord that starts a terminal command (`ctrl+g` by default). |
| `terminal.scrollbackBytes` | Per-session history budget. |
| `terminal.confirmOnActiveWork` | Ask before closing a pane that still has a running child. |
| `keyboard.*` | Chords. See [Navigation and keys](/docs/navigation) for defaults and conflicts. |
| `keyboard.settings` | Opens Settings, which has no permanent top-bar slot. |
| `keyboard.stickyNote` | Opens and minimizes the floating daily note (`alt+k`). |
| `keyboard.focusTimer` | Opens and minimizes the floating focus timer (`alt+f`). |
| `keyboard.timerToggle` | Starts, pauses or resumes the timer session (`alt+0`). |
| `keyboard.timerSkip` | Skips to the next session (`alt+]`). |
| `keyboard.timerReset` | Resets to a fresh focus session (`alt+r`). |
| `keyboard.tabSlots` | One chord per top-bar section (six). Extra slots are ignored. |
| `browser.command` | External browser launcher. `$BROWSER` wins when installed, then `browser.command`, then `xdg-open`. |
| `browser.bookmarks` | Quick links shown on the Browser start screen, in config order. |
| `browser.shortcuts` | Legacy setting retained when reading older config files; the search view does not use pinned shortcuts. |
| `browser.faviconFallback` | Legacy setting retained when reading older config files; the search view does not fetch favicons. |
| `editor.command` | `auto` resolves `$VISUAL`, `$EDITOR`, then `nvim`, `vim`, `nano`. |
| `notes.directory` | `auto` is `$XDG_DATA_HOME/mimir/notes`; the two spaces live below it. A path may start with `~`. |
| `notes.personal.directory` | Folder for the Personal notebook. `auto` is `<notes.directory>/personal`. Its password option encrypts text at rest. |
| `notes.work.directory` | Folder for the Work notebook. `auto` is `<notes.directory>/work`. |
| `notes.work.monthlyHours` | Hours the month is expected to reach (1-400, default 160). The attendance panel subtracts the time worked from it. |
| `notes.work.meetings` | Recurring meetings: `title`, three-letter `days`, and `start` / `end` as `HH:MM`. An empty list means none. |
| `stickyNote.directory` | Where daily note files are written. `auto` uses the notes directory. A path may start with `~`. |
| `timer.focusDuration` | Focus session length in minutes (1-120). Default is 25. |
| `timer.breakDuration` | Break session length in minutes (1-60). Default is 5. |
| `ui.targetFps` | Render loop ceiling (10-120). |
| `ui.theme` | A built-in id or a custom theme id. |
| `ui.hintsDismissed` | Hides first-run hint lines. |

## Editing in Settings

Settings shows the file exactly as it is on disk, including keys Mimir does not
know about. `Ctrl+S` validates JSON before writing and writes your text, not a
re-serialized copy; `r` reloads after an external edit when there is nothing
unsaved. Invalid JSON is never written - the parser's error is shown and the
buffer stays dirty. Warnings (a chord that needs the kitty protocol, a missing
shell) are shown above the buffer and do not block saving.

![Settings: the config file with its parser warnings above it](/shots/settings.svg)

## Validation rules

- Chords must parse (`modifier+key`, one key).
- `tabSlots` is padded to the number of top-bar sections (six), so a saved
  file keeps its chords when the bar changes without being rewritten.
- Numbers are clamped rather than rejected.
- Bookmarks missing a title or URL are dropped.

## Notes directory

Point `notes.directory` at an existing folder (Obsidian vault, Nextcloud
folder, a repo) and Mimir lists the note file types it knows from it. It does
not index nested folders; the directory is the list.

## Daily note

The daily note (`Alt+K`) is a floating, draggable panel that writes one
Markdown file per calendar day. Files are named `daily-YYYY-MM-DD.md` and
include a date header and a last-saved timestamp so they read clearly in any
editor outside Mimir.

Point `stickyNote.directory` at any folder to control where the files land.
`auto` uses the same directory as `notes.directory`. Because the files are
plain Markdown, they work in Obsidian, Nextcloud, or any other notes app.

## Focus timer

The focus timer (`Alt+F`, or the `r t` tab-bar button) opens a panel below the
tab bar and alternates focus and break sessions. `timer.focusDuration` sets the
focus length in minutes (default 25); `timer.breakDuration` sets the break
length (default 5). Both are clamped at runtime: focus to 1-120 minutes, break
to 1-60 minutes.

Use the panel buttons, or `Alt+0` to start, pause and resume, `Alt+]` to
skip to the next session, and `Alt+R` to reset to a fresh focus session. The
chords work from any section and open the panel, and the panel prints them in
its hint rows. When a session reaches zero the next one starts automatically:
focus flows into break, and break flows back into focus.

The `Focus` and `Break` rows adjust each duration in five minute steps. Changes
apply to the current session and are saved back to the config file, so they
survive a restart.
