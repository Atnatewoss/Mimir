---
title: "Notes"
description: "Choose a Markdown root, open an existing vault in place, and work in Personal or Work notebooks."
---

# Notes

Notes starts as a plain slate. The first time it opens, choose a folder. Mimir
reads Markdown and supported note files in that folder and its subfolders. An
Obsidian vault or a repository can be opened in place; Mimir does not copy or
rewrite existing files just by choosing the folder.

![Notes: the Personal notebook with the note open beside it](/shots/notes.svg)

The selected folder becomes the **Personal** notebook root. Mimir stores the
choice in `config.json` and creates a separate `Work` folder below it. On later
launches Notes opens the same location without asking again. Press `f` to point
either notebook at another existing folder.

| Keys | Action |
| --- | --- |
| `[` / `]` | Switch between Personal and Work |
| `j` / `k` | Move through the current notebook |
| `/` | Search titles, folders and note text |
| `n` | Create a note |
| `Enter` / `e` | Open or edit the selected entry |
| `f` | Choose a folder for the current notebook |
| `g` / `Shift+G` | First / last row |
| `l` | Copy the selected note's first link |
| `Shift+P` | Set a password for Personal |
| `o` / `x` | Open a non-text file in its app / open in `$EDITOR` |
| `Ctrl+S` / `Esc` | Save / leave the editor |

The rail groups notes by folder, newest first. The reading pane keeps one aligned
text column on wide terminals. Search filters the current notebook as you type.
Markdown files remain ordinary files and can also be opened in Obsidian, Neovim,
or another editor.

## Folder selection

At first use, the folder picker starts at your home directory. `j` / `k` move,
`Enter` opens a folder, `h` or `Backspace` goes up, and `c` selects the current
folder. The initial choice is required so Notes does not create an unchosen
notes directory. Later folder changes can be cancelled with `Esc`.

Mimir reads Markdown (`.md`, `.markdown`, `.mdx`), text, common documents,
drawings and images, up to three folders below the chosen root. Hidden folders
are skipped. Markdown and text open in the in-app editor; other formats keep
their bytes and open in their registered desktop application.

## Personal

Personal points at the folder selected during setup. It can be protected with a
password. `Shift+P` sets the password and encrypts text files at rest. The key
lives in memory for the session; Mimir never writes the password. Encrypted
notes render and edit inside Mimir. They cannot be opened in another editor as
their contents are encrypted on disk.

The note body is written with `Ctrl+S`. While editing, a hidden draft sits next
to the note and is restored if it is newer than the file. `Esc` discards an
unsaved edit and its draft.

## Work

Work is an ordinary notes folder and starts empty. It does not add a journal,
calendar, attendance sheet, or meetings to a fresh workspace.

The former planning pages are available as an optional template. Set
`notes.work.plannerEnabled` to `true` in Settings to show Today, Week, Quarter,
Attendance and Meetings. Meeting entries and attendance targets are configured
under `notes.work`; the defaults contain no meetings. Planner files are stored
as Markdown under Work and can be read in other editors.

When the planner is enabled, `i` / `o` clock in or out, and `Shift+I` /
`Shift+O` open a time prompt. `,` / `.` move through dates in the selected time
view. `j` / `k` navigate its lists, and `Enter` opens the related Markdown file.

## Links and images

Markdown headings, lists, tables, inline code and fenced code render in place.
A local image reference is shown below the note text. `l` copies the first link
to the clipboard so it can be used from the workspace.

## Drafts and encrypted files

A draft is written beside the note while you type and removed when you save.
In a password-protected Personal notebook, drafts are encrypted with the same
key as the note. Binary files are not encrypted, even when they sit in Personal.

## Configuration

`notes.directory` records the root selected during first use.
`notes.personal.directory` and `notes.work.directory` can point the notebooks
at separate locations. Set `notes.work.plannerEnabled` to opt into the planning
template. See [Configuration](/docs/configuration) for the full shape.
