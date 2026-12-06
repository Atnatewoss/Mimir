import type { MimirConfig } from "../../core/config";
import type { TerminalWorkspace } from "../../modules/terminal/terminal-manager";
import type { TabId } from "../../types/tab";

export interface BrowserRequest {
  id: number;
  url: string;
}

/**
 * Modules are either native (Mimir renders them) or integrations (Mimir
 * orchestrates an external tool). Both get the same small contract.
 */
export interface ModuleProps {
  /** True while this tab is the visible one; hidden modules do no work. */
  active: boolean;
  config: MimirConfig;
  workspace: TerminalWorkspace;
  onNotice: (message: string) => void;
  onHelp: () => void;
  onOpenTerminal: () => void;
  /** Switch to the Browser tab and navigate it to this URL. */
  onOpenBrowser?: (url: string) => void;
  /** Jump to another section from inside a module. */
  onOpenSection?: (tab: TabId) => void;
}
