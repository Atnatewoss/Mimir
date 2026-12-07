---
title: "Network and privacy"
description: "What Mimir sends over the network, the local files it keeps, and how to turn optional network calls off."
---

# Network and privacy

Mimir has no telemetry, no analytics, no accounts and no remote logging. It
does not phone home. The network calls below are the only ones the app makes on
its own behalf, and each one is tied to something you opened.

## Outbound calls

| Where | Destination | What is sent | When |
| --- | --- | --- | --- |
| System weather | `wttr.in` | The location you typed, or nothing | Only after you set a location with `l` |
| Browser icons | Each bookmark host | A request for the site's home page and icon | When the Browser is open |
| Browser icons fallback | `www.google.com/s2/favicons` | The bookmark's hostname | Only when the site publishes no usable icon |
| Movies | `en.wikipedia.org` | The film or series title | When artwork is resolved |
| Browser pages | The page's own server | A normal page request | When you navigate |
| Movies playback | The provider `luffy` uses | A search term | When you search |

Weather is opt-in: with no saved location, the System view makes no request and
shows `Set a location with l to load weather`. An earlier build resolved the
caller's approximate position from their IP address; that is no longer used.

The favicon fallback is on by default because many sites publish only a `.ico`
that the terminal image loader cannot draw. To keep every bookmark hostname off
Google, set:

```json
{
  "browser": {
    "faviconFallback": false
  }
}
```

Bookmarks still request their own site for an icon; the fallback only controls
the third-party service. Icons are cached under
`$XDG_CACHE_HOME/mimir/favicons`.

`git`, `gh`, `docker`, `bw` and `xdg-open` make their own network calls when you
use them. Those belong to the tool that owns the credentials, not to Mimir.

## Local files

Mimir keeps state under the XDG directories. None of it is uploaded.

| Path | Contents |
| --- | --- |
| `$XDG_CONFIG_HOME/mimir/config.json` | Settings, bookmarks, chords |
| `$XDG_CONFIG_HOME/mimir/repos.json` | The local parent folder for projects |
| `$XDG_CONFIG_HOME/mimir/weather.json` | The weather location, if set |
| `$XDG_CONFIG_HOME/mimir/themes/` | Theme plugins you added |
| `$XDG_STATE_HOME/mimir/sessions.json` | Layout and shell working directories, no output |
| `$XDG_STATE_HOME/mimir/browser.json` | Saved tabs and cookies, mode `0600` |
| `$XDG_STATE_HOME/mimir/layouts.json` | Named layouts saved from the palette |
| `$XDG_STATE_HOME/mimir/project.json` | The current and recent projects |
| `$XDG_STATE_HOME/mimir/screentime.json` | Seconds per section, last 30 days |
| `$XDG_STATE_HOME/mimir/error.log` | Renderer and section failures |
| `$XDG_DATA_HOME/mimir/notes/` | Notes, encrypted when the space has a password |

Browser cookies are readable by the user only, but they are not encrypted at
rest. Use **Browser actions → Clear browsing data** to remove saved tabs and
cookies; the state file is deleted and the index is dropped on the next start.
Deleting `browser.json` by hand has the same effect between runs.

## Secrets

The Vault reads from the Bitwarden CLI and never stores a secret. A copied field
stays on the clipboard for 30 seconds, then Mimir overwrites or releases it, and
locking the vault clears it immediately. Notes are encrypted in place when the
Personal space has a password; the password is never written to disk and there
is no reset.

Screen time counts seconds per section and writes only a section id and a
number. It does not record window titles, commands or file names.
