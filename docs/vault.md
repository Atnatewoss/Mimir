# Vault

The Vault is a separate Bitwarden integration. It is reached **only through the
command palette** (`Alt+P`, then `vault`): there is no Vault tab, no `Alt` slot, no
rail and no section. It has no configuration of its own and writes nothing to
disk.

The integration is the `bw` CLI. The CLI owns login, sync and the encrypted
store; Mimir is a keyboard-first view over it that copies one field at a time.

## Requirements

- The Bitwarden CLI on `PATH`:

  ```sh
  snap install bw
  # or
  npm install -g @bitwarden/cli
  # or unpack the release zip and put `bw` on your PATH
  ```

- A logged-in account. Run `bw login` once in Terminal (or anywhere); Mimir does
  not collect credentials for login.

`MIMIR_BW` may name a specific binary when `bw` is not on `PATH`. `BW_SESSION`,
if it is already exported when Mimir starts, is used as-is, so a window started
from an unlocked shell does not rotate that session.

## Using it

| Step | What happens |
| --- | --- |
| Palette → `Vault: Bitwarden secrets…` | Opens the panel and reads `bw status` |
| Locked | Type the master password, `Enter` to unlock |
| Unlocked | The item list opens; `/` filters locally |
| `Enter` / `u` / `t` | Copy the password / username / one-time code |
| `l` | Lock and drop the session |
| `Esc` | Close the panel (the session stays in memory for this window) |

List keys: `j`/`k` or arrows move, `Enter` copies the password, `u` the username,
`t` the TOTP code, `/` filters, `r` reloads, `l` locks, `Esc` closes. In the
filter, typing narrows the list, `Enter` copies the selected password and `Esc`
returns to the list.

The panel shows every item type (login, note, card, identity) with name, username
and host. Notes, cards and identities have no password field to copy; `bw` reports
that and the panel shows the message.

Pasting the master password works. The panel blurs whatever had focus behind it
before it opens, so a paste cannot fall through into a shell or an editor.

## Security model

- **Nothing is stored.** The session key exists only in Mimir's memory. No file,
  log, notice or config entry contains it, and closing Mimir ends it.
- **The master password never enters a widget.** The unlock screen is drawn from
  a length counter; the password is held in a ref and passed to `bw` through its
  environment (`unlock --passwordenv`), not through the command line, so it does
  not appear in `ps`.
- **Searches see summaries only.** `bw list items` is filtered down to name,
  username, host and whether a TOTP exists. Passwords, notes and TOTP seeds are
  dropped before anything reaches the UI.
- **Secrets are read one at a time.** A copy runs `bw get <field> --raw`, writes
  the value to the clipboard and forgets it. The value is never rendered and
  never kept in state.
- **The clipboard is the boundary.** Whatever you copy lives in the clipboard
  (and possibly a clipboard manager) until it is replaced. Mimir does not clear
  it; on a remote shell the copy may use OSC 52 and end up in the terminal's
  clipboard.

`bw unlock` issues a new session key and invalidates earlier ones. Unlocking
Mimir's vault therefore also invalidates a `BW_SESSION` used in another terminal,
which is standard Bitwarden CLI behaviour.

## What stays outside Mimir

- `bw login`, `bw logout`, `bw sync` and account or server changes.
- Editing, creating, deleting, sharing and attachments.
- Auto-fill and browser integration.
- Storing secrets anywhere in Mimir, the config, workspace state or notes.

If `bw` is missing the panel says so instead of pretending to unlock. If the
account is not logged in it points at `bw login`. Missing tools are reported
where they are used, never faked.
