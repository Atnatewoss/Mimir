---
title: "Mimir"
description: "Documentation for Mimir, a keyboard-first terminal workspace for Linux."
---

# Mimir

A terminal workspace for Linux: real shells first, the state of the machine one
keystroke away, and one flat top bar for everything else.

Mimir is a TUI workspace, not a terminal emulator. Shells and Neovim run in real
PTYs, mpv plays video in its own window, and documents open in their own
applications. The browser is the exception, with its own in-process engine.

## Install

Linux, Bun 1.4 or newer, and a shell.

```sh
git clone https://github.com/Atnatewoss/Mimir.git
cd Mimir
bun install
bun run build
./dist/mimir
```

Useful first commands:

```sh
./dist/mimir --fresh          # one clean shell
./dist/mimir --layout api     # start from a saved layout
./dist/mimir --check-config   # validate chords and print the config path
./dist/mimir project mimir    # select a project
```

## Read next

The full notes live in the repository's `docs` folder:

- [Architecture](https://github.com/Atnatewoss/Mimir/blob/main/docs/architecture.md)
- [Navigation and keys](https://github.com/Atnatewoss/Mimir/blob/main/docs/navigation.md)
- [Configuration](https://github.com/Atnatewoss/Mimir/blob/main/docs/configuration.md)
- [System](https://github.com/Atnatewoss/Mimir/blob/main/docs/system.md)
- [Containers](https://github.com/Atnatewoss/Mimir/blob/main/docs/containers.md)
- [Browser](https://github.com/Atnatewoss/Mimir/blob/main/docs/browser.md)
- [Files](https://github.com/Atnatewoss/Mimir/blob/main/docs/files.md)
- [Notes](https://github.com/Atnatewoss/Mimir/blob/main/docs/notes.md)
- [Movies](https://github.com/Atnatewoss/Mimir/blob/main/docs/movies.md)
- [Project](https://github.com/Atnatewoss/Mimir/blob/main/docs/project.md)
- [Vault](https://github.com/Atnatewoss/Mimir/blob/main/docs/vault.md)
- [Profile](https://github.com/Atnatewoss/Mimir/blob/main/docs/profile.md)
- [Themes](https://github.com/Atnatewoss/Mimir/blob/main/docs/themes.md)
