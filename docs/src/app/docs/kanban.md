---
title: "Tasks"
description: "Mimir Tasks: a local board and list with filtering, priorities, due dates, projects, details and tags."
---

# Tasks

Tasks is a first-class destination in Work mode. Open it from the top bar or
press `Alt+5`.

Tasks has a three-column **Board** and a compact **List**. Both show the same
local tasks, with filtering across title, project, tags and details. Tasks are
yours alone; Mimir does not sync them or share them with a service.

## Keys

| Key | Action |
| --- | --- |
| `h` / `l`, arrows | move between columns |
| `j` / `k`, arrows | move between tasks |
| `[` / `]` | switch Board and List |
| `/` | focus task filter |
| `n` | new task |
| `e` | edit the selected task title |
| `t` | edit comma-separated tags |
| `p` | set priority to low, normal or high |
| `d` | set or clear a `YYYY-MM-DD` due date |
| `g` | edit project |
| `m` | edit task details |
| `Space` | move to the next status |
| `x` | mark done |
| `Esc` | cancel an edit or return to Terminal |

Tasks show priority, due date, project and details alongside tags. Examples of
tags are `work`, `in-progress`, `follow-up`, and `done`. Tags are
trimmed, lowercased, de-duplicated, and stored without a leading `#`. Multiple
tags are separated by commas. The `in-progress` tag is independent of the
**In progress** column; use either one, or both, if it helps you scan.

## Local persistence

Tasks are saved to `$XDG_STATE_HOME/mimir/kanban.json`, or
`~/.local/state/mimir/kanban.json` when `XDG_STATE_HOME` is unset. Each task has
an id, title, status, tags, priority, optional due date, project, details,
created time, and updated time. Older task files load with default values for
the new fields. Writes replace the
file atomically and use mode `0600`. There is no background polling.

A corrupt or unreadable `kanban.json` is left untouched. Repair it, or move it
aside, before changing tasks; Mimir refuses to overwrite it.
