import { theme } from "../theme";
import { OverlayFrame } from "./OverlayFrame";

export interface ConfirmDialogProps {
  message: string;
  detail?: string;
}

export function ConfirmDialog({ message, detail }: ConfirmDialogProps) {
  return (
    <OverlayFrame title="confirm" width={50}>
      <text fg={theme.fgStrong}>{message}</text>
      {detail ? <text fg={theme.muted}>{detail}</text> : null}
      <box height={1} />
      <text fg={theme.dim}>Enter / y confirm · Esc / n cancel</text>
    </OverlayFrame>
  );
}
