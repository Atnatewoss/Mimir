import type { KeyEvent } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useEffect, useRef, useState } from "react";

/**
 * Keyboard and size subscriptions for a module.
 *
 * A hidden module keeps its view mounted for a while so search and selection
 * survive a quick tab switch. It must not keep its renderer listeners: with one
 * keypress listener per mounted module, visiting the sections exceeds Node's
 * default emitter limit of ten. These hooks subscribe only while the module is
 * the visible one, which also means a hidden view stops doing work.
 */

export function useModuleKeyboard(active: boolean, handler: (key: KeyEvent) => void): void {
  const renderer = useRenderer();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const listener = (key: KeyEvent) => handlerRef.current(key);
    renderer.keyInput.on("keypress", listener);
    return () => {
      renderer.keyInput.off("keypress", listener);
    };
  }, [active, renderer]);
}

export interface ModuleSize {
  width: number;
  height: number;
}

/** Terminal dimensions, subscribed only while visible; hidden views keep the last size. */
export function useModuleSize(active: boolean): ModuleSize {
  const renderer = useRenderer();
  const [size, setSize] = useState<ModuleSize>({ width: renderer.width, height: renderer.height });

  useEffect(() => {
    if (!active) return;
    // Catch up after a resize that happened while this view was hidden.
    setSize({ width: renderer.width, height: renderer.height });
    const listener = (width: number, height: number) => setSize({ width, height });
    renderer.on("resize", listener);
    return () => {
      renderer.off("resize", listener);
    };
  }, [active, renderer]);

  return size;
}
