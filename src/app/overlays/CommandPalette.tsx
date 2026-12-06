import type { InputRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
  /** Theme id to preview while the pointer is on this row. */
  previewTheme?: string;
}

export interface CommandPaletteProps {
  items: PaletteItem[];
  index: number;
  query: string;
  onQueryChange: (query: string) => void;
  /** Move the selection by whole rows; used by the mouse wheel. */
  onMove?: (delta: number) => void;
  /** The row under the pointer, or null when it leaves the list. */
  onItemHover?: (item: PaletteItem | null) => void;
}

/** Rows on screen at once; the window follows the selection beyond that. */
const VISIBLE_ROWS = 10;

/** One overlay over actions, tabs and sessions. Typing filters; arrows move. */
export function CommandPalette({
  items,
  index,
  query,
  onQueryChange,
  onMove,
  onItemHover,
}: CommandPaletteProps) {
  const inputRef = useRef<InputRenderable | null>(null);
  const hoverRef = useRef(onItemHover);
  hoverRef.current = onItemHover;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // A hovered theme preview must not outlive the row or the palette itself.
  useEffect(() => () => hoverRef.current?.(null), [items]);

  const maxStart = Math.max(0, items.length - VISIBLE_ROWS);
  const start = Math.min(Math.max(0, index - Math.floor(VISIBLE_ROWS / 2)), maxStart);
  const visible = items.slice(start, start + VISIBLE_ROWS);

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
        <box
          flexDirection="column"
          onMouseScroll={(event) => {
            const direction = event.scroll?.direction;
            if (direction === "up") onMove?.(-1);
            else if (direction === "down") onMove?.(1);
          }}
        >
          {visible.map((item, offset) => {
            const selected = start + offset === index;
            return (
              <box
                key={item.id}
                flexDirection="row"
                height={1}
                backgroundColor={selected ? theme.surfaceSoft : undefined}
                onMouseOver={() => onItemHover?.(item)}
                onMouseOut={() => onItemHover?.(null)}
              >
                <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
                <text fg={selected ? theme.fgStrong : theme.fg}>{item.label}</text>
                <box flexGrow={1} />
                {item.hint ? <text fg={theme.dim}>{item.hint}</text> : null}
              </box>
            );
          })}
        </box>
      )}
      <box height={1} />
      <text fg={theme.dim}>
        {items.length > VISIBLE_ROWS
          ? `${start + 1}-${Math.min(items.length, start + VISIBLE_ROWS)} of ${items.length} · ↑↓ scroll · Enter · Esc`
          : "↑↓ move · Enter run · Esc close"}
      </text>
    </OverlayFrame>
  );
}
