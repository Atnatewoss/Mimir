import type { TerminalSessionView } from "../../modules/terminal/terminal-manager";
import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface SessionSwitcherProps {
  sessions: TerminalSessionView[];
  index: number;
}

export function SessionSwitcher({ sessions, index }: SessionSwitcherProps) {
  return (
    <OverlayFrame title="sessions" width={56}>
      {sessions.length === 0 ? (
        <text fg={theme.muted}>No sessions in this tab.</text>
      ) : (
        sessions.map((session, position) => {
          const selected = position === index;
          return (
            <box key={session.id} flexDirection="row" backgroundColor={selected ? theme.surfaceSoft : undefined}>
              <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
              <box width={3}>
                <text fg={selected ? theme.fgStrong : theme.muted}>{position + 1}</text>
              </box>
              <text fg={selected ? theme.fgStrong : theme.muted}>{session.title}</text>
              {session.attention === "bell" ? <text fg={theme.accent}> ●</text> : null}
              {session.attention === "output" ? <text fg={theme.muted}> ·</text> : null}
              <box width={2} />
              <text fg={theme.dim}>{session.cwd}</text>
            </box>
          );
        })
      )}
      <box height={1} />
      <text fg={theme.dim}>j/k move · Enter switch · r rename · Esc close</text>
    </OverlayFrame>
  );
}
