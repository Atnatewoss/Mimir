import type { ReactNode } from "react";
import { theme } from "../theme";

export interface OverlayFrameProps {
  title?: string;
  width?: number;
  children: ReactNode;
}

/** A centered panel. No backdrop dimming: terminal cells are too expensive to fake. */
export function OverlayFrame({ title, width, children }: OverlayFrameProps) {
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      zIndex={10}
    >
      <box
        flexDirection="column"
        border
        borderStyle="rounded"
        borderColor={theme.borderActive}
        backgroundColor={theme.surface}
        paddingLeft={2}
        paddingRight={2}
        paddingTop={1}
        paddingBottom={1}
        minWidth={width ?? 44}
        maxWidth={72}
        title={title ? ` ${title} ` : undefined}
        titleColor={theme.accent}
        titleAlignment="left"
      >
        {children}
      </box>
    </box>
  );
}

export function HintRow({ keys, label, keysWidth = 22 }: { keys: string; label: string; keysWidth?: number }) {
  return (
    <box flexDirection="row">
      <box width={keysWidth} flexShrink={0}>
        <text fg={theme.fg}>{keys}</text>
      </box>
      <text fg={theme.muted}>{label}</text>
    </box>
  );
}
