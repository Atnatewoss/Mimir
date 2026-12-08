---
title: "Browser"
description: "Mimir's in-process browser: reader-first pages, an opt-in interactive viewport, tabs, bookmarks, history and cookies."
---

# Browser

The Browser section renders pages in the terminal through an in-process engine
(WebAssembly, no Chromium, no headless browser to install). It is a reading and
checking surface, not a replacement for a full desktop browser - `o` hands the
current URL to Firefox when a page needs the real thing.

![The browser: toolbar, tab rail and the page](/shots/browser.svg)

## Browser chrome

The section is laid out like a real browser: a navigation toolbar, a vertical
rail on the left, the page, and a contextual key hint line at the bottom. The
toolbar carries back, forward, reload or stop, home, the address field, the
bookmark star, reader view and the actions menu. The status line names the
engine and the current mode.

The rail holds the tabs and nothing else. Each tab shows the site's own icon,
its title and a spinner while it loads; a site whose icon is not available
shows its first letter instead, so a tab is never an anonymous row. The active
tab carries the accent bar and a `×` to close it, and `+` opens a new one. The
rail scrolls on its own, so many tabs never squeeze the titles.

The address field labels what `Enter` will do: `url` for an address, `search`
for a bare word (DuckDuckGo), and nothing while the field is empty. The security
marker reflects the scheme (`⬢` https, `⬡` http, `◇` local, `○` new tab).

## New tab

A new tab is a home page, not a dump of every bookmark: the Mimir mark, a search
field, and a grid of shortcuts. The field is the address bar, so clicking it (or
pressing `u`) puts the cursor there; a bare word searches DuckDuckGo and anything
else is treated as an address.

The grid holds twelve shortcuts. The order is the URLs pinned with `Shift+P`,
then one bookmark from each group so no folder is invisible, then the rest of the
library in order. `a` widens the grid to all bookmarks and `a` again returns to
the shortcuts. Shortcuts are references into `browser.bookmarks`, never copies,
so pinning and unpinning never duplicates a bookmark record.

Arrows or `h`/`j`/`k`/`l` move through the grid, `Enter` opens the selected
shortcut, and a click opens the one under the pointer. The grid shows `Your
bookmarks 12` with the library total beside it, and the footer repeats the keys
for the current mode.

### Icons

Every bookmark shows the site's own icon. Mimir reads the home page's
`<link rel="icon">` entries and prefers the raster ones: png, webp, jpeg, gif and
the 180px `apple-touch-icon`, because the terminal image loader decodes only
those formats. Google's favicon service is the fallback for sites that publish
just an `.ico` or an SVG, put the icon on another host, or declare nothing. Set
`browser.faviconFallback` to `false` to keep every hostname off that service; see
[Network and privacy](/docs/privacy).

Icons are files under `$XDG_CACHE_HOME/mimir/favicons`, one per host, so a host
is downloaded once and the first frame after a restart can paint from the cache.
Only the first 96 KB of a home page is read for its icon links, a host that
fails is remembered for six hours instead of being retried on every render, and
a bookmark with no drawable icon shows a neutral dot rather than an invented
letter.

### Bookmarks

Bookmarks live in the new tab grid, not in the sidebar. `b` on any page adds it
to the `Saved` group or removes it again. On the new tab, `a` widens the grid to
the full library; `Enter` or a click opens the selected entry.

Moving a bookmark between groups, renaming it or changing its URL is
configuration: edit `browser.bookmarks` (title, URL, group) and the grid and the
new tab follow, keeping your order. Entries that share a group label stay under
one heading even if another group appears between them in the file, and entries
added to the defaults in a later release are merged into an unmodified default
list.

## Keys

| Keys | Action |
| --- | --- |
| `u` or `/` | Address bar |
| `Ctrl+L` | Address bar while the page has focus |
| `Enter` | Go / open the selected shortcut |
| `←` `→` `↑` `↓` | Move through the shortcut grid |
| `j` / `k` | Move through shortcuts, links or menu rows |
| `a` | Show all bookmarks on the new tab, or only the shortcuts |
| `Shift+P` | Pin or unpin the selected shortcut |
| `Shift+J` / `Shift+K` | Scroll by a page |
| `g` / `Shift+G` | Top / bottom |
| `h` / `l` | Back / forward, or move along the shortcuts |
| `t` | New tab |
| `w` or `x` | Close tab |
| `[` / `]` | Previous / next tab |
| `1`…`9` | Select a tab |
| `v` | Opt the current site into the interactive viewport, or back to reader |
| `Shift+V` | Redraw the viewport |
| `f` | Focus the page (then keys go to the site) |
| `Esc` | Stop loading, close a menu, or leave page focus |
| `r` | Reload (or restart the engine after an error) |
| `b` | Bookmark or unbookmark the current page |
| `m` | Open the browser actions menu |
| `o` | Open the current URL in Firefox |

Reader view is the default. Pages are laid out as text with links, which is
cheap and readable. The text keeps one measured column, with no second list of
links beside it; `j` and `k` step through the page's links and the status line
names the target URL until the page changes or `Esc` clears it. `v` opts the current site into the interactive viewport for
the rest of the session: the page is drawn as an image and receives clicks,
typing and wheel events at character-cell resolution. The choice is per host, so
following a link to another site returns to reader view. `Shift+V` redraws on
demand; there is no idle screenshot timer, so a static page costs nothing while
it sits open. `Esc` always returns to browser controls, so a page can never
swallow the keys that get you out.

Screenshots are capped at 1600x1000 pixels, however wide the section is. The
terminal scales the image to fit, so a larger raster would cost more time and
memory without adding readable detail. When a site needs real rendering, video
or an app that tinybrowser cannot run, `o` opens it in Firefox.

## When a page breaks the engine

The engine is WebAssembly running in Mimir's own process, so its output goes to
the interface's terminal. Mimir keeps that output out of the frame, and reports
the failure in the page area instead of letting engine text paint over the tab
rail and the status line. A fetch that settles after the engine is gone counts
as a failed load of that page: it is written to the crash log at
`$XDG_STATE_HOME/mimir/error.log`, never printed over the workspace.

A page that traps the engine leaves the instance unusable: every later call
fails with `cannot enter component instance`, and pressing `r` cannot help
because the same dead instance is still there. Mimir notices the trap, starts a
fresh engine and keeps the tab rail, so every tab still holds its address and
`r` fetches it again. Cookies are carried over with the restart.

## Session state

Tabs, history and cookies live in
`$XDG_STATE_HOME/mimir/browser.json` with mode `0600`. **Browser actions**
(`m`) has **Clear browsing data**, which deletes the file, disposes the engine
and starts a clean session without a restart. The engine starts on first use and
stops when the section is closed; page timers only run while the section is
visible, so a background tab does not burn CPU.

Downloads, extensions, WebGL and video are out of scope by design. When a page
needs them, `o` is one keystroke away.
