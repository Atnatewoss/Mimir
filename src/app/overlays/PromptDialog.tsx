import type { InputRenderable } from "@opentui/core";
import { useEffect, useRef } from "react";
import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface PromptDialogProps {
  title: string;
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  footer?: string;
}

/** A single-line text prompt for names that have no inline field of their own. */
export function PromptDialog({ title, label, placeholder, value, onChange, onSubmit, footer }: PromptDialogProps) {
  const inputRef = useRef<InputRenderable | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <OverlayFrame title={title} width={48}>
      <text fg={theme.muted}>{label}</text>
      <box height={1} />
      <box border borderStyle="rounded" borderColor={theme.borderActive} paddingLeft={1} paddingRight={1}>
        <input ref={inputRef} value={value} focused onInput={onChange} onSubmit={onSubmit} placeholder={placeholder} />
      </box>
      <box height={1} />
      <text fg={theme.dim}>{footer ?? "Enter save · Esc cancel"}</text>
    </OverlayFrame>
  );
}
