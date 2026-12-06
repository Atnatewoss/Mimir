import type { InputRenderable, KeyEvent } from "@opentui/core";
import { useKeyboard, usePaste, useRenderer, useTerminalDimensions } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OverlayFrame } from "../../app/overlays/OverlayFrame";
import { theme } from "../../app/theme";
import { copyText } from "../../services/clipboard/clipboard";
import {
  forgetVaultSession,
  hasVaultSession,
  listVaultItems,
  lockVault,
  readVaultField,
  readVaultStatus,
  unlockVault,
  type VaultField,
  type VaultItem,
  type VaultStatus,
} from "../../services/vault/vault";

type Phase = "loading" | "unavailable" | "unauthenticated" | "error" | "password" | "list" | "search";

const WIDTH = 72;
const FIXED_ROWS = 12;
const MAX_VISIBLE = 12;

function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function kindLabel(item: VaultItem): string {
  if (item.hasTotp) return "otp";
  return item.kind === "login" ? "login" : item.kind;
}

function phaseForStatus(state: VaultStatus["state"]): Phase {
  if (state === "unavailable" || state === "unauthenticated" || state === "error") return state;
  return "password";
}

export interface VaultPanelProps {
  onClose: () => void;
  onNotice: (message: string) => void;
}

/**
 * The whole Bitwarden integration. Palette-only and modal: there is no Vault
 * tab, no keybinding and no state on disk. The panel unlocks, searches locally
 * over item summaries, copies one field at a time and locks.
 */
export function VaultPanel({ onClose, onNotice }: VaultPanelProps) {
  const renderer = useRenderer();
  const { height } = useTerminalDimensions();
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [items, setItems] = useState<VaultItem[]>([]);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState("");
  // The password lives in a ref: state updates can lag behind fast input, and
  // keeping the secret out of React state also keeps it out of devtools.
  const passwordRef = useRef("");
  const [passwordLength, setPasswordLength] = useState(0);
  const unlocking = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const searchRef = useRef<InputRenderable | null>(null);

  const clearPassword = useCallback(() => {
    passwordRef.current = "";
    setPasswordLength(0);
  }, []);

  const loadItems = useCallback(async (id: number) => {
    // Status is only for the account line; the session decides the phase.
    const [list, next] = await Promise.all([listVaultItems(), readVaultStatus().catch(() => null)]);
    if (id !== request.current) return;
    if (next) setStatus(next);
    setItems(list);
    setIndex(0);
    setPhase("list");
  }, []);

  /** Status first, then the list when this process already holds a session. */
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setError(null);
    setBusy(true);
    try {
      if (hasVaultSession()) {
        try {
          await loadItems(id);
          return;
        } catch (cause) {
          // An expired or invalidated key is not a crash: drop it and ask again.
          forgetVaultSession();
          setError(failure(cause));
        }
      }
      const next = await readVaultStatus();
      if (id !== request.current) return;
      setStatus(next);
      setPhase(phaseForStatus(next.state));
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, [loadItems]);

  useEffect(() => {
    void refresh();
    // A modal over a focused terminal would otherwise receive pasted text in
    // the shell behind it — including a pasted master password.
    const focused = renderer.currentFocusedRenderable;
    if (focused) renderer.blurRenderable(focused);
    return () => {
      request.current += 1;
      passwordRef.current = "";
    };
  }, [refresh, renderer]);

  useEffect(() => {
    if (phase === "search") searchRef.current?.focus();
  }, [phase]);

  const submitPassword = useCallback(async () => {
    if (!passwordRef.current || unlocking.current) return;
    unlocking.current = true;
    setBusy(true);
    setError(null);
    try {
      await unlockVault(passwordRef.current);
      clearPassword();
      await refresh();
      onNotice("Vault unlocked");
    } catch (cause) {
      setError(failure(cause));
      setPhase("password");
    } finally {
      unlocking.current = false;
      setBusy(false);
    }
  }, [clearPassword, onNotice, refresh]);

  const lock = useCallback(async () => {
    request.current += 1;
    await lockVault();
    setItems([]);
    clearPassword();
    setQuery("");
    setIndex(0);
    setError(null);
    const next = await readVaultStatus();
    setStatus(next);
    setPhase(phaseForStatus(next.state));
    onNotice("Vault locked");
  }, [clearPassword, onNotice]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      `${item.name} ${item.username} ${item.host}`.toLowerCase().includes(needle),
    );
  }, [items, query]);

  const selected = Math.min(index, Math.max(0, matches.length - 1));
  const visible = Math.max(4, Math.min(MAX_VISIBLE, height - FIXED_ROWS));
  const windowStart = Math.max(0, Math.min(selected - Math.floor(visible / 2), matches.length - visible));

  const copyField = useCallback(
    async (item: VaultItem | undefined, field: VaultField) => {
      if (!item) return;
      try {
        const value = await readVaultField(item.id, field);
        const result = await copyText(renderer, value);
        onNotice(
          result === "failed"
            ? `Copy failed · ${field} for ${clip(item.name, 24)}`
            : `Copied ${field} · ${clip(item.name, 24)}`,
        );
      } catch (cause) {
        onNotice(failure(cause));
      }
    },
    [onNotice, renderer],
  );

  const move = useCallback(
    (delta: number) => {
      if (matches.length === 0) return;
      setIndex((value) => Math.max(0, Math.min(matches.length - 1, Math.min(value, matches.length - 1) + delta)));
    },
    [matches.length],
  );

  usePaste((event) => {
    if (phase !== "password" || unlocking.current) return;
    event.stopPropagation();
    const pasted = new TextDecoder().decode(event.bytes).replace(/\r?\n$/, "");
    if (!pasted) return;
    passwordRef.current += pasted;
    setPasswordLength(passwordRef.current.length);
  });

  useKeyboard((key: KeyEvent) => {
    if (key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (phase === "password") {
      // Modal: nothing typed here belongs to the shell behind it, and the
      // password never reaches an input renderable.
      key.stopPropagation();
      if (name === "escape") {
        onClose();
      } else if (name === "return") {
        void submitPassword();
      } else if (name === "backspace") {
        passwordRef.current = passwordRef.current.slice(0, -1);
        setPasswordLength(passwordRef.current.length);
      } else if (!key.ctrl && !key.meta && !key.option && name !== "tab") {
        const typed = key.sequence;
        if (typed && typed.length > 0 && !/[\u0000-\u001f]/.test(typed)) {
          passwordRef.current += typed;
          setPasswordLength(passwordRef.current.length);
        }
      }
      return;
    }

    if (phase === "search") {
      if (name === "escape") {
        key.stopPropagation();
        setPhase("list");
        return;
      }
      if (name === "down" || name === "up") {
        key.stopPropagation();
        move(name === "down" ? 1 : -1);
        return;
      }
      if (name === "return") {
        key.stopPropagation();
        void copyField(matches[selected], "password");
      }
      // Everything else is the filter input's.
      return;
    }

    if (phase === "list") {
      key.stopPropagation();
      if (name === "escape") {
        onClose();
      } else if (name === "j" || name === "down") {
        move(1);
      } else if (name === "k" || name === "up") {
        move(-1);
      } else if (name === "return") {
        void copyField(matches[selected], "password");
      } else if (name === "u") {
        void copyField(matches[selected], "username");
      } else if (name === "t") {
        void copyField(matches[selected], "totp");
      } else if (name === "/") {
        setPhase("search");
      } else if (name === "l") {
        void lock();
      } else if (name === "r") {
        void refresh();
      }
      return;
    }

    if (phase === "unavailable" || phase === "unauthenticated" || phase === "error") {
      key.stopPropagation();
      if (name === "escape") onClose();
      else if (name === "r") void refresh();
    }
  });

  const email = status?.email ?? "";
  const header = phase === "list" || phase === "search" ? `${matches.length} of ${items.length}` : busy ? "bw" : "";

  return (
    <OverlayFrame title="vault · bitwarden" width={WIDTH}>
      <box flexDirection="row" height={1}>
        <text fg={theme.fgStrong}>{email || "Bitwarden"}</text>
        <box flexGrow={1} />
        {header ? <text fg={theme.dim}>{header}</text> : null}
      </box>

      {phase === "loading" ? <text fg={theme.muted}>Reading bw status…</text> : null}

      {phase === "unavailable" ? (
        <>
          <text fg={theme.danger}>The Bitwarden CLI (bw) is not installed.</text>
          <text fg={theme.muted}>Install it and put bw on PATH; MIMIR_BW can name a binary directly.</text>
        </>
      ) : null}

      {phase === "unauthenticated" ? (
        <>
          <text fg={theme.warning ?? theme.danger}>Not logged in to Bitwarden.</text>
          <text fg={theme.muted}>Run bw login in Terminal, then open the vault again.</text>
        </>
      ) : null}

      {phase === "error" ? (
        <>
          <text fg={theme.danger}>{clip(error ?? "Could not read the vault status", WIDTH - 4)}</text>
          <text fg={theme.dim}>r retry · Esc close</text>
        </>
      ) : null}

      {phase === "password" ? (
        <>
          <text fg={theme.dim}>Unlock in this window. The key stays in memory and is never written to disk.</text>
          <box height={1} />
          <text fg={theme.muted}>Master password</text>
          <box border borderStyle="single" borderColor={theme.borderActive} height={3} paddingLeft={1} paddingRight={1}>
            <text fg={theme.fg}>
              {passwordLength === 0 ? <span fg={theme.dim}>type to unlock</span> : null}
              {passwordLength > 0 ? `${"•".repeat(Math.min(passwordLength, 48))}${passwordLength > 48 ? "…" : ""}▏` : "▏"}
            </text>
          </box>
          {error ? <text fg={theme.danger}>{clip(error, WIDTH - 4)}</text> : null}
          {busy ? <text fg={theme.muted}>Unlocking…</text> : null}
          <text fg={theme.dim}>Enter unlock · Esc close</text>
        </>
      ) : null}

      {phase === "list" || phase === "search" ? (
        <>
          {phase === "search" ? (
            <box flexDirection="row" height={1}>
              <text fg={theme.accent}>/ </text>
              <input
                ref={searchRef}
                flexGrow={1}
                value={query}
                placeholder="filter by name, user or host"
                onInput={(value) => {
                  setQuery(value);
                  setIndex(0);
                }}
                backgroundColor={theme.surface}
                focusedTextColor={theme.fg}
                cursorColor={theme.accent}
              />
            </box>
          ) : (
            <text fg={theme.dim}>
              {query ? `filter: ${clip(query, 40)}` : "All items · passwords stay in Bitwarden until copied"}
            </text>
          )}
          <box height={1} />
          {matches.length === 0 ? (
            <text fg={theme.muted}>{items.length === 0 ? "The vault is empty." : "No items match this filter."}</text>
          ) : (
            matches.slice(windowStart, windowStart + visible).map((item, position) => {
              const absolute = windowStart + position;
              const active = absolute === selected;
              return (
                <box
                  key={item.id}
                  flexDirection="row"
                  height={1}
                  backgroundColor={active ? theme.surfaceSoft : undefined}
                >
                  <text fg={active ? theme.accent : theme.dim}>{active ? "▌ " : "  "}</text>
                  <box width={26} flexShrink={0}>
                    <text fg={active ? theme.fgStrong : theme.fg}>{clip(item.name, 25)}</text>
                  </box>
                  <box flexGrow={1}>
                    <text fg={theme.muted}>{clip(item.username, 22)}</text>
                  </box>
                  <box width={19} flexShrink={0}>
                    <text fg={theme.dim}>{clip(item.host, 18)}</text>
                  </box>
                  <box width={8} flexShrink={0}>
                    <text fg={theme.dim}>{kindLabel(item)}</text>
                  </box>
                </box>
              );
            })
          )}
          <box height={1} />
          <text fg={theme.dim}>
            {phase === "search"
              ? "type to filter · ↑↓ move · Enter copy password · Esc back"
              : "j/k move · Enter password · u user · t otp · / filter · r reload · l lock"}
          </text>
          <text fg={theme.dim}>Secrets are copied to the clipboard, never shown or saved.</text>
        </>
      ) : null}

      {phase === "loading" || phase === "unavailable" || phase === "unauthenticated" ? (
        <text fg={theme.dim}>Esc close</text>
      ) : null}
    </OverlayFrame>
  );
}
