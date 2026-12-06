import type { InputRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import type { ProjectCandidate } from "../../services/project/project";
import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface ProjectPickerProps {
  candidates: ProjectCandidate[];
  index: number;
  query: string;
  /** Shown when typing a path that is not in the list yet. */
  pathHint: string | null;
  onQueryChange: (query: string) => void;
}

/**
 * Current Project selector. The list is recent projects plus the checkouts in
 * the configured local parent; typing filters it and also accepts a path.
 */
export function ProjectPicker({ candidates, index, query, pathHint, onQueryChange }: ProjectPickerProps) {
  const inputRef = useRef<InputRenderable | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const rows = candidates.slice(0, 10);

  return (
    <OverlayFrame title="project" width={66}>
      <box flexDirection="row" height={1}>
        <text fg={theme.accent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          placeholder="Filter projects, or type a path"
          onInput={onQueryChange}
          backgroundColor={theme.surface}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
        />
      </box>
      <box height={1} />
      {rows.length === 0 ? (
        pathHint ? (
          <box flexDirection="row" height={1} backgroundColor={theme.surfaceSoft}>
            <text fg={theme.accent}>▌ </text>
            <text fg={theme.fgStrong}>Use {pathHint}</text>
          </box>
        ) : (
          <text fg={theme.muted}>No projects found. Type a path to one.</text>
        )
      ) : (
        rows.map((candidate, position) => {
          const selected = position === index;
          return (
            <box
              key={candidate.path}
              flexDirection="row"
              height={1}
              backgroundColor={selected ? theme.surfaceSoft : undefined}
            >
              <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
              <box width={22} flexShrink={0}>
                <text fg={selected ? theme.fgStrong : theme.fg}>{candidate.name}</text>
              </box>
              <text fg={theme.dim}>{candidate.path}</text>
              {candidate.current ? <text fg={theme.accent}> · current</text> : null}
            </box>
          );
        })
      )}
      <box height={1} />
      <text fg={theme.dim}>j/k move · Enter select · Esc close · a typed path works too</text>
    </OverlayFrame>
  );
}
