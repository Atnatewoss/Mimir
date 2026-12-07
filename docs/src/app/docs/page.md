---
title: "Overview"
description: "Mimir documentation: install the Linux terminal workspace, learn the keys, configure themes and explore every section."
---

# Mimir

A terminal workspace for Linux: real shells first, the state of the machine one
keystroke away, and one flat top bar for everything else.

Mimir is a TUI workspace, not a terminal emulator. Shells and Neovim run in real
PTYs, mpv plays video in its own window, and documents open in their own
applications. The browser is the exception, with its own in-process engine.

![Mimir on the Terminal section, with the top bar and the session tabs](/shots/terminal.svg)

## Install

Linux, Bun 1.4 or newer, and a shell.

```sh
git clone https://github.com/Atnatewoss/Mimir.git
cd Mimir
bun install
bun run build
./dist/mimir
```

Tagged releases also publish a standalone `mimir-linux-x64` binary and a
SHA-256 checksum, so Bun is only needed to build from source.

Useful first commands:

```sh
./dist/mimir --fresh          # one clean shell
./dist/mimir --layout api     # start from a saved layout
./dist/mimir --check-config   # validate chords and print the config path
./dist/mimir --version        # print the version
./dist/mimir project mimir    # select a project
```

## Read next

The full notes are in the sidebar:

- [Architecture](/docs/architecture)
- [Navigation and keys](/docs/navigation)
- [Configuration](/docs/configuration)
- [System](/docs/system)
- [Containers](/docs/containers)
- [Browser](/docs/browser)
- [Files](/docs/files)
- [Notes](/docs/notes)
- [Movies](/docs/movies)
- [Project](/docs/project)
- [Vault](/docs/vault)
- [Identities](/docs/profile)
- [Themes](/docs/themes)
- [Network and privacy](/docs/privacy)
