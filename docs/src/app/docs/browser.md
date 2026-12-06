---
title: "Browser"
description: "Mimir's in-process browser: grouped bookmarks, reader view, interactive viewport, tabs, history and cookies."
---

# Browser

The Browser section renders pages in the terminal through an in-process engine
(WebAssembly, no Chromium, no headless browser to install). It is a reading and
checking surface, not a replacement for a full desktop browser - `o` hands the
current URL to Firefox when a page needs the real thing.

## Start screen

New tabs open on grouped bookmarks:

| Group | Entries |
| --- | --- |
| AI | ChatGPT, Claude, Grok, DeepSeek, Z.ai (GLM) |
| Docs | Google Docs, Google Calendar, Google Drive, Gmail |
| Reference | MDN, DevDocs, Wikipedia, cheat.sh |
| Work | GitHub |
| Read | Hacker News, Lobsters, w3m, Browsh |
| Social | X, Reddit, Discord, YouTube |

The list is scrollable, and `j`/`k` plus `Enter` work without touching the
mouse. Bookmarks are configuration: edit `browser.bookmarks` (title, URL,
group) and the start screen follows, keeping your order. Entries added to the
defaults in a later release are merged into an unmodified default list, so an
upgrade does not leave you with a stale 6-entry start screen.

## Keys

| Keys | Action |
| --- | --- |
| `u` or `/` | Address bar |
| `Enter` | Go / open the selected bookmark |
| `j` / `k` | Move through bookmarks, or scroll the page |
| `Shift+J` / `Shift+K` | Scroll by a page |
| `g` / `Shift+G` | Top / bottom |
| `h` / `l` | Back / forward |
| `t` | New tab |
| `w` or `x` | Close tab |
| `[` / `]` | Previous / next tab |
| `1`…`9` | Select a tab |
| `v` | Toggle reader view and interactive viewport |
| `Shift+V` | Redraw the viewport |
| `f` | Focus the page (then keys go to the site) |
| `Esc` | Leave page focus, back to browser controls |
| `r` | Reload (or restart the engine after an error) |
| `o` | Open the current URL in Firefox |

In reader view, pages are laid out as text with links; in the interactive
viewport, the page is drawn as an image and receives clicks, typing and wheel
events at character-cell resolution. `Esc` always returns to browser controls,
so a page can never swallow the keys that get you out.

## Session state

Tabs, history and cookies live in
`$XDG_STATE_HOME/mimir/browser.json` with mode `0600`. The engine starts on
first use and stops when the section is closed; page timers only run while the
section is visible, so a background tab does not burn CPU.

Downloads, extensions, WebGL and video are out of scope by design. When a page
needs them, `o` is one keystroke away.
