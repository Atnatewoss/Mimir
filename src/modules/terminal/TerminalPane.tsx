import {
  EmbeddedTerminalRenderable,
  type EmbeddedTerminalOptions,
  type KeyEvent,
  type RenderContext,
} from "@opentui/core";
import { extend } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import { theme } from "../../app/theme";
import type { TerminalSession } from "./TerminalSession";

/**
 * OpenTUI ships a Ghostty-backed VT parser as `EmbeddedTerminalRenderable`.
 * React has no built-in element for it, so it is registered in the component
 * catalogue here. The renderable is a screen, not a process: `TerminalSession`
 * owns the PTY and pipes bytes in both directions.
 */

type MimirTerminalOptions = EmbeddedTerminalOptions & { scrollbackBytes?: number };

const DEFAULT_SCROLLBACK = 1_000_000;

export class MimirTerminalRenderable extends EmbeddedTerminalRenderable {
  constructor(ctx: RenderContext, options: MimirTerminalOptions) {
    const { scrollbackBytes, ...rest } = options;
    super(ctx, {
      ...rest,
      maxScrollback: scrollbackBytes ?? DEFAULT_SCROLLBACK,
      transparentBackground: false,
    });
  }
}

extend({ "mimir-terminal": MimirTerminalRenderable });

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "mimir-terminal": typeof MimirTerminalRenderable;
  }
}

export interface TerminalPaneHandle {
  focus(): void;
  blur(): void;
  selectedText(): string | null;
  /** Deliver a key the app already intercepted (e.g. unknown after a prefix). */
  sendKey(key: KeyEvent): void;
}

export interface TerminalPaneProps {
  session: TerminalSession;
  active: boolean;
  scrollbackBytes: number;
  onResize: (cols: number, rows: number) => void;
  onReady: (handle: TerminalPaneHandle) => () => void;
}

export function TerminalPane({ session, active, scrollbackBytes, onResize, onReady }: TerminalPaneProps) {
  const ref = useRef<MimirTerminalRenderable | null>(null);
  const [exited, setExited] = useState(session.isExited);
  const resizeRef = useRef(onResize);
  const readyRef = useRef(onReady);
  resizeRef.current = onResize;
  readyRef.current = onReady;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    element.onData = (data) => session.write(data);
    element.onTerminalResize = (cols, rows) => {
      session.resize(cols, rows);
      resizeRef.current(cols, rows);
    };

    const stopData = session.onData((data) => element.write(data));
    const stopExit = session.onExit(() => setExited(true));
    const unregister = readyRef.current({
      focus: () => element.focus(),
      blur: () => element.blur(),
      selectedText: () => (element.hasSelection() ? element.getSelectedText() : null),
      sendKey: (key) => {
        element.handleKeyPress(key);
      },
    });

    if (active) element.focus();

    return () => {
      stopData();
      stopExit();
      unregister();
      element.blur();
    };
    // The session identity is what binds emulator and PTY together.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (active) element.focus();
    else element.blur();
  }, [active]);

  return (
    <box flexGrow={1} flexDirection="column" minWidth={1} minHeight={1}>
      <mimir-terminal
        ref={ref}
        flexGrow={1}
        flexBasis={0}
        minWidth={1}
        minHeight={1}
        scrollbackBytes={scrollbackBytes}
      />
      {exited ? (
        <text fg={theme.dim}>session ended · Ctrl+N starts another</text>
      ) : (
        <box height={0} />
      )}
    </box>
  );
}
