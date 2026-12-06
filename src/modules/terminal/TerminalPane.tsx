import {
  EmbeddedTerminalRenderable,
  MouseButton,
  type EmbeddedTerminalOptions,
  type KeyEvent,
  type RenderContext,
} from "@opentui/core";
import { extend, useRenderer } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import { theme } from "../../app/theme";
import { formatChord } from "../../core/config";
import { copyText } from "../../services/clipboard/clipboard";
import type { TerminalSession } from "./TerminalSession";

/**
 * OpenTUI ships a Ghostty-backed VT parser as `EmbeddedTerminalRenderable`.
 * React has no built-in element for it, so it is registered in the component
 * catalogue here. The renderable is a screen, not a process: `TerminalSession`
 * owns the PTY and pipes bytes in both directions.
 */

type MimirTerminalOptions = EmbeddedTerminalOptions & { scrollbackBytes?: number };

const DEFAULT_SCROLLBACK = 1_000_000;

/**
 * The scroll API is native but not exposed by OpenTUI's public surface yet;
 * `scrollBy`/`getScroll` are the two pieces Mimir needs.
 */
type ScrollInternals = {
  handle: { context: unknown } | null;
  lib: {
    contextEmbeddedTerminalScroll(context: unknown, handle: unknown, delta: number): void;
  };
};

export class MimirTerminalRenderable extends EmbeddedTerminalRenderable {
  constructor(ctx: RenderContext, options: MimirTerminalOptions) {
    const { scrollbackBytes, ...rest } = options;
    super(ctx, {
      ...rest,
      maxScrollback: scrollbackBytes ?? DEFAULT_SCROLLBACK,
      transparentBackground: false,
    });
  }

  /** Positive lines scroll toward the live screen, negative into history. */
  scrollBy(lines: number): void {
    if (lines === 0) return;
    const internals = this as unknown as ScrollInternals;
    if (!internals.handle) return;
    internals.lib.contextEmbeddedTerminalScroll(internals.handle.context, internals.handle, Math.trunc(lines));
    this.requestRender();
  }

  scrollPage(direction: 1 | -1): void {
    const { visible } = this.getScroll();
    this.scrollBy(direction * Math.max(1, visible - 1));
  }

  scrollToEdge(edge: "top" | "bottom"): void {
    // `offset` is the distance from the live screen, and `total` includes the
    // visible rows, so the furthest history position is total - visible.
    const { offset, total, visible } = this.getScroll();
    if (edge === "top") this.scrollBy(-Math.max(0, total - visible - offset));
    else this.scrollBy(offset);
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
  scrollPage(direction: 1 | -1): void;
  scrollToEdge(edge: "top" | "bottom"): void;
  /** Deliver a key the app already intercepted (e.g. unknown after a prefix). */
  sendKey(key: KeyEvent): void;
}

export interface TerminalPaneProps {
  session: TerminalSession;
  active: boolean;
  scrollbackBytes: number;
  newSession: string;
  onResize: (cols: number, rows: number) => void;
  onReady: (handle: TerminalPaneHandle) => () => void;
}

export function TerminalPane({ session, active, scrollbackBytes, newSession, onResize, onReady }: TerminalPaneProps) {
  const renderer = useRenderer();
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
      scrollPage: (direction) => element.scrollPage(direction),
      scrollToEdge: (edge) => element.scrollToEdge(edge),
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
    <box
      flexGrow={1}
      flexDirection="column"
      minWidth={1}
      minHeight={1}
      onMouseUp={(event) => {
        // Right click copies what is selected, the way a terminal emulator does.
        if (event.button !== MouseButton.RIGHT) return;
        const element = ref.current;
        if (!element?.hasSelection()) return;
        const text = element.getSelectedText();
        if (text) void copyText(renderer, text);
      }}
    >
      <mimir-terminal
        ref={ref}
        width="100%"
        flexGrow={1}
        flexBasis={0}
        minWidth={1}
        minHeight={1}
        scrollbackBytes={scrollbackBytes}
      />
      {exited ? (
        <text fg={theme.dim}>session ended · {formatChord(newSession)} starts another</text>
      ) : (
        <box height={0} />
      )}
    </box>
  );
}
