# Project instructions

Mimir is a keyboard-first terminal workspace. Linux is the supported target.

## Writing

- Do not use em dashes. Use commas, colons, parentheses or a full stop instead.
- Do not use en dashes either. Write ranges with a hyphen, such as `10-120`.
- Do not use emojis in code, comments, docs, commit messages or pull request text.
- Keep prose direct. Explain why a decision was made, not only what changed.

## Workflow

- Work on a branch. `main` takes changes through pull requests.
- Use conventional commit prefixes, one concern per commit:
  `fix(area): ...`, `feat(area): ...`, `docs: ...`, `test(area): ...`,
  `chore: ...`.
- Do not add attribution lines or co-author trailers to commits.
- Update the matching page under `docs/src/app/docs/` when behavior changes.
- Never commit secrets, credentials, tokens or local paths.

## Before opening a pull request

```sh
bunx tsc --noEmit
bun test
bun run build
```

- Use the pull request template in `.github/PULL_REQUEST_TEMPLATE.md`.
- Say what you verified and what you could not verify.
- Keep unrelated formatting and refactors out of the diff.

## Code rules

- Modules receive `ModuleProps` and must not reach into the shell.
- Services do not import views.
- Do not poll while a section is hidden.
- Do not send signals to user processes.
- Do not read secret values. Profile and Vault code handle metadata only.
