---
title: "Kanban"
description: "A personal local kanban board with in-progress tracking, comma-separated tags, and keyboard controls."
---

# Kanban

Open the command palette with `Alt+P`, type `Kanban`, and press `Enter`.

The board has three columns: **To do**, **In progress**, and **Done**. Tasks are
yours alone; Mimir does not sync them or share them with a service.

## Keys

| Key | Action |
| --- | --- |
| `h` / `l`, arrows | move between columns |
| `j` / `k`, arrows | move between tasks |
| `n` | new task |
| `e` | edit the selected task title |
| `t` | edit comma-separated tags |
| `Space` | move to the next status |
| `x` | mark done |
| `Esc` | cancel an edit or close Kanban |

Examples of tags are `work`, `in-progress`, `follow-up`, and `done`. Tags are
trimmed, lowercased, de-duplicated, and stored without a leading `#`. Multiple
tags are separated by commas. The `in-progress` tag is independent of the
**In progress** column; use either one, or both, if it helps you scan.

## Local persistence

Tasks are saved to `$XDG_STATE_HOME/mimir/kanban.json`, or
`~/.local/state/mimir/kanban.json` when `XDG_STATE_HOME` is unset. Each task has
an id, title, status, tags, created time, and updated time. Writes replace the
file atomically and use mode `0600`. There is no background polling.

A corrupt or unreadable `kanban.json` is left untouched. Repair it, or move it
aside, before changing tasks; Mimir refuses to overwrite it.
