# Repos

Repos is a recent-first inventory of repositories you already have. It does not
clone, fetch, pull, push or mutate branches; it reads local checkouts and the
authenticated GitHub CLI, then hands repository and pull-request pages to the
Browser section.

## Local

`s` sets the **local parent** folder. Its immediate children are checked for a
`.git` directory or worktree file — no recursive walk of your home directory.
Each checkout shows branch, dirty marker, ahead/behind counts, last commit,
author, path and `origin` URL.

## Remote

`Shift+S` sets a GitHub owner or organization. Leave it blank to use the account
`gh` has already authenticated.

## Using it

| Keys | Action |
| --- | --- |
| `1` / `2` / `3` | Local / Remote / All (All sorts by recent activity) |
| `/` | Filter names, paths, owners, languages |
| `r` | Refresh (results cached for one minute) |
| `Enter` / `o` | Open the repository on GitHub in Browser |
| `p` | Recent pull requests, open and closed |
| `d` | Local working-tree diff |
| `f` | GitHub's fork page |
| `y` | Copy the path or URL |
| `c` | Copy the clone URL |

The local scan is read-only. Creating a fork is deliberately left to GitHub's
fork page. Authentication stays in `gh`; Mimir never reads a token.

The local parent and remote owner live in `repos.json` beside the config.
