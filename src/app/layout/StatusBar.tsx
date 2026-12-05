import { useTerminalDimensions } from "@opentui/react";
import { theme } from "../theme";

export interface StatusHint {
  keys: string;
  label: string;
}

export interface StatusBarProps {
  hints: StatusHint[];
  right: string;
  pending: string | null;
  notice: string | null;
}

export function StatusBar({ hints, right, pending, notice }: StatusBarProps) {
  const { width, height } = useTerminalDimensions();
  const compact = width < 74;

  const parts = hints.map((hint) => `${hint.keys} ${hint.label}`);
  let left = parts.join(compact ? " · " : "   ");
  if (pending) left = `${pending} …`;
  if (notice) left = notice;

  const room = Math.max(0, width - right.length - 4);
  if (left.length > room) left = left.slice(0, Math.max(0, room - 1)) + (room > 1 ? "…" : "");

  return (
    <box flexDirection="column" flexShrink={0}>
      {height > 6 ? <text fg={theme.border}>{"─".repeat(Math.max(1, width))}</text> : null}
      <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
        <text fg={pending ? theme.accent : notice ? theme.fg : theme.muted}>{left}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{right}</text>
      </box>
    </box>
  );
}
