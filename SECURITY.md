# Security policy

Mimir runs on the user's machine and talks to local tools such as `bw`, `docker`
and `gh`, so a security report may involve a secret or a file outside Mimir's
own state. Please report privately rather than opening a public issue.

## Reporting

Use GitHub's private vulnerability reporting on
[Atnatewoss/Mimir](https://github.com/Atnatewoss/Mimir/security/advisories/new).
Include the version or commit, the terminal, the steps to reproduce and what an
attacker gains. If the report involves the Bitwarden CLI, say which session
(Mimir-owned or inherited `BW_SESSION`) was in use; never paste a session key or
a password.

Expect an acknowledgement within a few days. There is no bug bounty.

## Scope

In scope:

- The Browser engine and anything a page can make Mimir read or write.
- Notes encryption and the Personal space lock.
- The Vault panel, clipboard writes and `bw` process handling.
- Terminal escape handling and any path where page or feed text reaches the
  screen.
- File handling in Notes, Files and Movies.

Out of scope:

- A compromised shell, `bw`, `docker`, `gh`, `luffy`, `mpv` or `xdg-open`.
- Secrets the user puts in the environment or in a shell Mimir did not start.
- The terminal emulator, multiplexer or operating system.

## Supported versions

Mimir is pre-1.0. Fixes land on `main` and in the next tagged release; there are
no long-lived security branches yet.
