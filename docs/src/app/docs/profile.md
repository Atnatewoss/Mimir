---
title: "Identities"
description: "Mimir Identities: local accounts and AI-model inventory with metadata only, read-only detections and manual entries."
---

# Identities

Identities (the `profile` module) is a local inventory of the identities you
already have. It has no top-bar slot: `Alt+P` then `Identities` opens it. It
stores
**metadata only** in `profiles.json` beside the config, mode `0600`: name,
provider, handle, URL, note, category, local/remote scope and a favorite flag.
Mimir never stores passwords, OAuth tokens or API-key values, and never signs in
to or polls a remote service. Opening a remote account is a normal URL or
`mailto:` handoff.

![Identities: the account inventory](/shots/identities.svg)

## Accounts

Manual entries are grouped by local and remote scope, alongside read-only
detections from the machine:

- the global git `user.name` / `user.email`;
- accounts reported by `gh auth status` (the token line is never copied);
- email identities found in Thunderbird profiles.

| Keys | Action |
| --- | --- |
| `n` | New account |
| `e` | Edit |
| `f` | Favorite |
| `o` | Open URL or `mailto:` |
| `c` | Copy the handle |
| `d` | Delete |
| `/` | Filter |

Detected accounts are read-only; add a manual entry to get an editable copy.

## AI models

The AI Models view lists models reported by `ollama list` and shows which known
provider environment variables are set - variable names only, never values.
Provider rows are an inventory, not a chat client.

## Settings

Per-detector switches, the default scope for new accounts, and an immediate
re-detect on change. Detectors run only while the section is visible or after an
explicit refresh, and each one can be turned off. The section starts no
processes beyond the short `git`, `gh` and `ollama` queries used for detection.

`Tab` or `1`/`2`/`3` move between Accounts, AI Models and Settings. In a form,
`Enter` advances, `Ctrl+S` saves, `Esc` cancels.
