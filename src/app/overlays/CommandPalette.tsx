import type { InputRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  items: PaletteItem[];
  index: number;
  query: string;
  onQueryChange: (query: string) => void;
}

/** One overlay over actions, tabs and sessions. Typing filters; arrows move. */
export function CommandPalette({ items, index, query, onQueryChange }: CommandPaletteProps) {
  const inputRef = useRef<InputRenderable | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <OverlayFrame title="palette" width={64}>
      <box flexDirection="row" height={1}>
        <text fg={theme.accent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          placeholder="Type an action, tab or session"
          onInput={onQueryChange}
          backgroundColor={theme.surface}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
        />
      </box>
      <box height={1} />
      {items.length === 0 ? (
        <text fg={theme.muted}>Nothing matches.</text>
      ) : (
        items.slice(0, 10).map((item, position) => {
          const selected = position === index;
          return (
            <box key={item.id} flexDirection="row" height={1} backgroundColor={selected ? theme.surfaceSoft : undefined}>
              <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
              <text fg={selected ? theme.fgStrong : theme.fg}>{item.label}</text>
              <box flexGrow={1} />
              {item.hint ? <text fg={theme.dim}>{item.hint}</text> : null}
            </box>
          );
        })
      )}
      <box height={1} />
      <text fg={theme.dim}>↑↓ move · Enter run · Esc close</text>
    </OverlayFrame>
  );
}
