# Contributing to Mimir

Small, focused changes are easiest to review and hardest to break. A fix for one
section, a new note format, a clearer error: those are ideal. A refactor that
touches every module is a separate conversation first.

## Set up

```sh
bun install
bun run dev        # runs src/index.tsx directly
bun test
bun run typecheck
bun run build      # dist/mimir, a compiled binary
```

Linux is the supported target: system and process views read `/proc` and
`/sys`. Bun 1.4+ is required.

To try a change without touching your real config:

```sh
XDG_CONFIG_HOME=$(mktemp -d) XDG_STATE_HOME=$(mktemp -d) bun run dev
```

`mimir --check-config` validates chords against the config file and prints its
path without starting the UI.

## Where things live

| Path | Contents |
| --- | --- |
| `src/app` | Shell: section state, rail, status bar, overlays, theme |
| `src/core` | Config, config warnings, chords, keymap, prefix state machine |
| `src/modules/<section>` | One directory per section, a view and its local pieces |
| `src/services` | PTYs, `/proc` probes, stores, browser engine, integrations |
| `src/types` | Shared section and session types |
| `test` | Unit tests and one in-process UI test |

Modules get `ModuleProps` and never reach into the shell. Services do not import
views. Break either rule and the section will not stay independent.

The docs site explains section mounting, sampling policy and shutdown in
`docs/src/app/docs/architecture.md`, and the key map in
`docs/src/app/docs/navigation.md`.

## Adding a section

1. Add the id to `TabId` and `TAB_DEFINITION` in `src/types/tab.ts`.
2. Put it in a rail group and give it a glyph.
3. Add `src/modules/<section>/<Section>View.tsx` accepting `ModuleProps`.
4. Mount it behind a `Layer` in `src/app/layout/Workspace.tsx`.
5. Extend the palette and help overlay if it introduces keys.
6. Add a short page under `docs/src/app/docs/` and a row in the README table.

Sections after the ninth have no `Alt` slot on purpose. Do not invent chords
that collide with the terminal prefix.

## Behavior that is not negotiable

- **Do not send signals to user processes.** The Processes view is read-only.
- **Do not rewrite files you cannot edit as text.** Documents, drawings and
  images keep their bytes; they are handed to their owning application.
- **Do not poll in the background.** Sample while a section is visible, then
  stop. A hidden view should cost nothing.
- **Do not swallow the escape routes.** `Esc` must always return to Mimir's own
  controls, including inside the browser viewport.
- **Do not make color the only signal.** Health readings keep their number and
  bar next to the color.
- **Do not read secrets.** Profile checks variable names, never values; tokens
  stay in `gh` and other tools.

## Style

- TypeScript, strict, no `any` in new code. Prefer narrow unions over booleans
  that mean three things.
- Comments explain *why* a decision was made, not what the line does. If the
  reason is in the docs, link it.
- Theme colors come from `src/app/theme.ts`; never hardcode a hex value in a
  view.
- Keep user-facing text lowercased in hints and sentence case in prose, matching
  the existing views.
- Tests: Bun's built-in runner. Pure services are the cheapest place to test;
  `test/app.test.tsx` drives the real shell in-process and is deliberately
  small.

## Commits

Conventional prefixes, one concern per commit:

```
feat(system): color health meters by resource threshold
fix(notes): keep line endings when saving in place
docs: split system details out of the README
test(browser): cover bookmark migration from the old defaults
```

Do not add self-attribution lines or co-author trailers. Explain the reason for
the change in the body when the subject cannot carry it.

## Pull requests

Work on a branch; `main` takes changes through pull requests.

```sh
git switch main
git pull --ff-only
git switch -c fix/short-description
# commit with conventional prefixes, then:
git push -u origin fix/short-description
gh pr create --fill
```

The PR template is in `.github/PULL_REQUEST_TEMPLATE.md`; issue templates are
under `.github/ISSUE_TEMPLATE/`. Fill in the verification section with the
commands you actually ran, not the ones you meant to run.

- Say what changed and how you checked it. "Typecheck passes; pressed `e`,
  edited, `Ctrl+S`, file on disk has the new line" is a good check note.
- Mention anything you could not verify (no Wayland terminal, no `gh` login).
- Keep unrelated reformatting out of the diff.
- If a change alters behavior described in the docs site
  (`docs/src/app/docs/`), update that page in the same PR.

## Reporting bugs

Include the Mimir version, terminal (and whether it supports the kitty keyboard
protocol), distro, the exact keys you pressed, and what happened instead.
`mimir --check-config` output helps for key-related issues.

## Releasing

1. Bump `version` in `package.json` and update the changelog entry if there is one.
2. Tag `vX.Y.Z` and push the tag. The release workflow runs typecheck, tests and
   the build, then publishes `mimir-linux-x64` with a SHA-256 checksum.
3. Download the published binary and smoke-test it outside the repo:
   `--version`, `--check-config`, open a shell, open the Browser and navigate one
   page. The Browser loads embedded WASM that a source run does not exercise the
   same way.
4. Call out the binary size (about 150 MB) and any new network behavior in the
   release notes.
