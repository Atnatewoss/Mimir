import { Component, type ErrorInfo, type ReactNode } from "react";
import { logError, errorLogPath } from "../services/state/error-log";
import { theme } from "./theme";

/**
 * A section that throws must not take the workspace down with it. The fallback
 * keeps the shell, the rail and the other tabs usable, and switching away and
 * back resets the boundary so a transient failure can recover.
 */

interface SectionBoundaryProps {
  /** Changing this value retries a failed section. */
  resetKey: unknown;
  children: ReactNode;
}

interface SectionBoundaryState {
  error: Error | null;
}

export class SectionBoundary extends Component<SectionBoundaryProps, SectionBoundaryState> {
  state: SectionBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): SectionBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logError("section", error, info.componentStack);
  }

  componentDidUpdate(previous: SectionBoundaryProps): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
        <text fg={theme.danger}>This section stopped rendering.</text>
        <text fg={theme.muted}>Switch away and back to retry.</text>
        <text fg={theme.dim}>{errorLogPath()}</text>
      </box>
    );
  }
}
