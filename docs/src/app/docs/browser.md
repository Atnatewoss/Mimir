---
title: "Browser"
description: "Mimir's in-process browser: grouped bookmarks, reader view, interactive viewport, tabs, history and cookies."
---

# Browser

The Browser section renders pages in the terminal through an in-process engine
(WebAssembly, no Chromium, no headless browser to install). It is a reading and
checking surface, not a replacement for a full desktop browser - `o` hands the
current URL to Firefox when a page needs the real thing.

![The browser: toolbar, bookmark rail and the page](/shots/browser.svg)

## Browser chrome

The section is laid out like a real browser: a navigation toolbar, a vertical
rail on the left, the page, and a contextual key hint line at the bottom. The
toolbar carries back, forward, reload or stop, home, the address field, the
bookmark star, reader view and the actions menu. The status line names the
engine and the current mode.

The rail holds the tabs on top and the bookmarks below them. Each tab shows a
site marker, its title and a spinner while it loads; the active tab carries the
accent bar and a `×` to close it, and `+` opens a new one. The rail scrolls on
its own, so many tabs never squeeze the titles. Bookmarks are listed by group
under `BOOKMARKS`, with the current page marked in the accent colour; clicking
one opens it.

The address field labels what `Enter` will do: `url` for an address, `search`
for a bare word (DuckDuckGo), and nothing while the field is empty. The security
marker reflects the scheme (`⬢` https, `⬡` http, `◇` local, `○` new tab).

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
group) and the start screen follows, keeping your order. Entries that share a
group label are shown under one heading even if another group appears between
them in the file. Entries added to the defaults in a later release are merged
into an unmodified default list, so an upgrade does not leave you with a stale
6-entry start screen.

The rail lists every bookmark, so a group with many entries simply scrolls
instead of collapsing into a menu. Press `b` on any page to add it to the
`Saved` group, or press `b` again to remove it. The start screen keeps the wider
grid for browsing when the page area is empty.

## Keys

| Keys | Action |
| --- | --- |
| `u` or `/` | Address bar |
| `Ctrl+L` | Address bar while the page has focus |
| `Enter` | Go / open the selected bookmark |
| `j` / `k` | Move through bookmarks, links or menu rows |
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
| `Esc` | Stop loading, close a menu, or leave page focus |
| `r` | Reload (or restart the engine after an error) |
| `b` | Bookmark or unbookmark the current page |
| `m` | Open the browser actions menu |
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
