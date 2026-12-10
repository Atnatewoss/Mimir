import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface RenameDialogProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function RenameDialog({ value, onChange, onSubmit }: RenameDialogProps) {
  return (
    <OverlayFrame title="rename session" width={48}>
      <text fg={theme.muted}>Name</text>
      <box height={1} />
      <box border borderStyle="rounded" borderColor={theme.borderActive} paddingLeft={1} paddingRight={1}>
        <input value={value} focused onInput={onChange} onSubmit={onSubmit} placeholder="session name" />
      </box>
      <box height={1} />
      <text fg={theme.dim}>Enter save · Esc cancel</text>
    </OverlayFrame>
  );
}
