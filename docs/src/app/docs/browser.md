---
title: "Browser"
description: "Mimir's small web search workspace: aligned results, local bookmarks, and handoff to the desktop browser."
---

# Browser

Browser is a search surface in Work mode. It shows a search field, clean result
rows, and a short bookmark list. Mimir does not try to render full web pages in
the terminal. Open a result in your normal browser for reading, forms, video,
or sites that need JavaScript.

## Search

Type a query and press `Enter`. Mimir requests search results from DuckDuckGo,
then displays each result's title, host, and summary. Search results stay in the
section; selecting one or pressing `Enter` opens its URL in the desktop browser.

The query goes to DuckDuckGo. Mimir does not send analytics or save a search
history. The provider request is made only when you submit a search. If the
provider is unreachable or changes its result markup, use **Open search in
browser** to continue directly on DuckDuckGo.

## Bookmarks

The start screen shows bookmarks from `browser.bookmarks`. Edit the title, URL,
or group in Settings to change them. Selecting a bookmark opens it in the
desktop browser. `$BROWSER` is preferred when installed, followed by
`browser.command` and then `xdg-open`.

Links opened from Notes or the Project panel use the same handoff. Mimir does
not keep browser cookies, page history, or web content.

## Keys

| Keys | Action |
| --- | --- |
| `/` or `u` | Focus the search field |
| `Enter` in the field | Search |
| `j` / `k`, `↑` / `↓` | Move through results |
| `Enter` or `o` on a result | Open it in the desktop browser |
| `r` | Repeat the current search |
| `Esc` | Leave the search field |
| `?` | Keyboard shortcuts |

## Requirements

Search requires a network connection. Opening a result requires a desktop
browser or an available `xdg-open` handler. Set `browser.command` if your
system uses a different launcher.
