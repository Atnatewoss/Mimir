---
title: "Notes"
description: "Two notebooks: Personal with an optional password and encryption at rest, and Work with the day, week, quarter, attendance and meeting notes."
---

# Notes

Notes are two notebooks over ordinary folders: **Personal** and **Work**. Both
are Markdown files on disk, so they still open in Obsidian, Neovim or any other
editor, and both can point at a folder you choose. The difference is what the
notes are for, and what protects them.

![Notes: the Personal notebook with the note open beside it](/shots/notes.svg)

| Space | Key | Folder | Password |
| --- | --- | --- | --- |
| Personal | `p` | `notes.personal.directory` | Optional, encrypts text at rest |
| Work | `w` | `notes.work.directory` | None, by design |

`p` and `w` switch spaces from anywhere in the section; the rail changes with
the space. Under the fixed rows the rail lists the folder's notes, one group
per folder, newest first: the title, the first line of prose beside it, and how
long ago it changed (`now`, `12m`, `3h`, `yesterday`, `Mar 4`). A file sitting
in the root is listed before the subfolders, and an empty folder still shows its
heading, so the rail always says which folder is being read.

Press `/` to search the current notebook by title, folder, date metadata or the
first line of note text. The list filters as you type; `Enter` or `Esc` returns
to the rail, and `j` / `k` moves through the matches.

The right-hand pane is the note: a breadcrumb with the folder, the title, a
quiet line with the format and the date, and the text in one measured column
instead of stretching across a wide terminal.

## Choosing a folder

Both notebooks read a folder you already keep notes in, and its subfolders come
with it. `f` opens a folder browser at the current notebook folder: `j` / `k`
move, `Enter` opens the highlighted folder, `h` or `Backspace` goes up a level,
`c` adopts the folder being browsed, and `Esc` leaves the list as it was.

Adopting a folder writes it to `notes.personal.directory` or
`notes.work.directory`, so the next launch opens the same place. Three levels
of subfolders are read, hidden folders are ignored, and the notebook's own
folders are not repeated in the list: `journal` in Personal, `weeks`,
`meetings` and `attendance` in Work.

## Personal

The rail starts with `Journal`, then the notes in the folder.

`d` (or `Enter` on the journal row) opens today's entry, creating
`journal/YYYY-MM-DD.md` from a template with Morning, Work and Evening
sections. It is one file per day, so the journal is a folder you can read from
another app.

### The password

Press `Shift+P` on an empty Personal space to set a password. Mimir derives a
key with scrypt, writes a small `.mimir-lock.json` holding the salt and a hash of
the key, and encrypts every text file already in the folder with AES-256-GCM.
Notes created afterwards are written encrypted too.

The password itself is never stored. On the next launch the space shows a lock
card: type the password in the prompt row and press `Enter`. A wrong password is
rejected by the verifier, not by failing to decrypt a file. The key lives in
memory for the session only, so quitting Mimir closes the notebook.

Encrypted notes render, preview and edit inside Mimir. `o` and `x` are refused
for them, because a desktop editor would show ciphertext. Setting a password is
one way: Mimir does not remove one, and there is no password reset. Keep the
password somewhere safe.

Images and other binaries in a password space keep their bytes; they are listed
and handled like any other file, and they are not encrypted. Do not rely on the
password for a picture.

## Work

The rail is: `Today`, the current week, the quarter, `Attendance`, `Meetings`,
then the notes in the folder.

`Today` shows the clock-in and clock-out times, the time spent, the month's
balance and the meetings of the day. `i` clocks in, `o` clocks out; both write the
timesheet row with the current time.

`Shift+I` and `Shift+O` open the same two entries as a prompt filled with the
current time, so a shift that started before Mimir was open, or a time that needs
correcting, is typed in. The prompt takes `HH:MM`, or the shorter `8:5`, and
`Enter` writes it; `Esc` cancels without touching the file.

### Attendance

`Attendance` is the month table. Each row is a day with the date written the
long way: `Tuesday, December 8, 2026`. Times are `HH:MM`; spent time is
calculated from them, and a shift that runs past midnight still counts as one
day.

Under the table, Mimir totals the month against `notes.work.monthlyHours`
(default 160). It shows the time worked, the time left (or how far over the
target), and a bar. `e` opens the file itself, `[` and `]` change the month.
The file is `attendance/YYYY-MM.md`, a plain Markdown table, so a row can also
be typed by hand.

```markdown
# Attendance, December 2026

| Date | In | Out |
| --- | --- | --- |
| Tuesday, December 8, 2026 | 08:05 | 16:40 |
```

### Week and quarter

The week row shows every day from Monday to Sunday with the time attended and
the meetings that fall on that day. `[` and `]` move a week; `Enter` writes or
opens that week's note, `weeks/YYYY-Www.md`.

The quarter row lists every week of the current quarter with its attended time
and whether its note exists. `j` / `k` move, `[` / `]` are not needed there,
and `Enter` opens that week's note. That is the place the projects of a quarter
are organised: one week note per week, in order, beside the hours.

### Meetings

The meeting schedule comes from `notes.work.meetings`. The defaults are the ones
this workspace uses:

```json
[
  { "title": "Team sync", "days": ["mon", "fri"], "start": "07:00", "end": "08:00" },
  { "title": "Daily standup", "days": ["mon", "tue", "wed", "thu", "fri"], "start": "13:30", "end": "13:45" }
]
```

The panel lists the recurring meetings and the occurrences in the current week.
`m` jumps to it, `[` / `]` choose a meeting, and `Enter` creates or opens that
meeting's note for its next slot this week: `meetings/YYYY-MM-DD-<title>.md`.

## Markdown, images and links

Markdown notes render with headings, lists, tables, inline code and fenced code.
The first image reference in a note is drawn in the terminal below the text:
`![alt](screenshot.png)` resolves next to the note, and an `https` image URL is
fetched by the terminal. `l` opens the note's first link (Markdown or a bare
URL) in the Browser section.

## Files

| Key | Action |
| --- | --- |
| `p` / `w` | Personal / Work |
| `d` | Today's journal (Personal) |
| `t` / `a` / `m` | Today, Attendance, Meetings (Work) |
| `j` / `k` | Move through the rail |
| `/` | Search this notebook |
| `g` / `Shift+G` | First / last row |
| `Enter` / `e` | Open or edit the selected entry |
| `n` | New note |
| `f` | Choose the folder the notebook reads |
| `i` / `o`, `Shift+I` / `Shift+O` | Clock in or out now, or at a time you type (Work timesheet) |
| `[` / `]` | Previous / next month, week or meeting |
| `l` | Open the note's link |
| `Shift+P` | Set the Personal password |
| `o` / `x` | Open in its app / open in `$EDITOR` (plain files) |
| `Ctrl+S` / `Esc` | Save / leave the editor |
| `r` | Refresh the clock, the list and the totals |

The note itself is written by `Ctrl+S`; until then the header says `unsaved`.
The buffer is also written beside the note as `.<name>.draft` while you type,
and again when the section is left or Mimir closes. Reopening a note whose draft
is newer than the file restores it, the header says `draft restored`, and an
unopened note with a waiting draft says `unsaved draft` under its title. `Ctrl+S`
writes the note and removes the draft; `Esc` discards both. The draft is hidden,
so it never appears in the list, and in a password space it is encrypted like
the note.

## Formats

| Kind | Extensions | How it opens |
| --- | --- | --- |
| Markdown | `.md` `.markdown` `.mdx` | Edited in place |
| Text | `.txt` `.rst` `.org` `.adoc` `.text` `.log` | Edited in place |
| Document | `.pdf` `.doc` `.docx` `.odt` `.rtf` `.pages` `.epub` | Desktop application |
| Drawing | `.excalidraw` `.drawio` `.dio` `.fig` `.sketch` `.svg` | Desktop application |
| Image | `.png` `.jpg` `.jpeg` `.webp` `.gif` `.heic` | Desktop application |

A file that is not text is never rewritten: the preview shows its format, date
and size and hands it to the application registered for it.

The default folders are `$XDG_DATA_HOME/mimir/notes/personal` and
`.../notes/work`; `f` picks another one, or see
[Configuration](/docs/configuration) to set it in the config, including a
synced folder.
