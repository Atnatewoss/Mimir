import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface LayoutPickerEntry {
  name: string;
  detail: string;
}

export interface LayoutPickerProps {
  entries: LayoutPickerEntry[];
  index: number;
}

export function LayoutPicker({ entries, index }: LayoutPickerProps) {
  return (
    <OverlayFrame title="layouts" width={56}>
      {entries.length === 0 ? (
        <text fg={theme.muted}>No saved layouts yet. Save one from the palette.</text>
      ) : (
        entries.map((entry, position) => {
          const selected = position === index;
          return (
            <box key={entry.name} flexDirection="row" backgroundColor={selected ? theme.surfaceSoft : undefined}>
              <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
              <text fg={selected ? theme.fgStrong : theme.muted}>{entry.name}</text>
              <box flexGrow={1} />
              <text fg={theme.dim}>{entry.detail}</text>
            </box>
          );
        })
      )}
      <box height={1} />
      <text fg={theme.dim}>j/k move · Enter load · d delete · Esc close</text>
    </OverlayFrame>
  );
}
