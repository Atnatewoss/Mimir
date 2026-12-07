---
title: "Files"
description: "Browse the real Linux filesystem in Mimir with inline image and MP4 previews, filtering and desktop handoff for documents."
---

# Files

Files starts in your home directory and browses the real filesystem. Nothing is
copied or indexed; the list is the directory.

![Files: the folder list with a preview pane](/shots/files.svg)

| Keys | Action |
| --- | --- |
| `j` / `k` | Select |
| `Enter` / `l` | Open a folder, or hand a file to the desktop handler |
| `h` / `Backspace` | Parent directory |
| `H` | Home |
| `R` | Filesystem root |
| `/` | Filter the current folder |
| `.` | Show hidden entries |
| `r` | Reload |
| `o` | Open the selection with `xdg-open` |

## Previews

- **Images** (PNG, JPEG, WebP, GIF) render inline through OpenTUI's image node.
- **Video** plays inline when it is MP4/H.264. `Space` pauses or resumes, `m`
  toggles audio. The player is unloaded when you leave the section so it cannot
  keep running in the background.
- **Text and source** files show a bounded preview.
- **Everything else** - PDFs, audio, archives, unsupported codecs - stays as
  metadata and opens with the desktop handler.

Symlinks are marked with `@`. Photo and video previews never write anything to
disk; caching is limited to the render pipeline.
