import { formatChord, type MimirConfig } from "../../core/config";
import { theme } from "../theme";
import { HintRow, OverlayFrame } from "./OverlayFrame";

export interface HelpOverlayProps {
  config: MimirConfig;
}

export function HelpOverlay({ config }: HelpOverlayProps) {
  const keys = config.keyboard;
  const prefix = formatChord(config.terminal.prefix);

  return (
    <OverlayFrame title="keys">
      <text fg={theme.fgStrong}>Global</text>
      <HintRow keys={formatChord(keys.nextTab)} label="next tab" />
      <HintRow keys={formatChord(keys.prevTab)} label="previous tab" />
      <HintRow keys="Alt+1 … Alt+9" label="go to tab" />
      <HintRow keys={formatChord(keys.newSession)} label="new session" />
      <HintRow keys={formatChord(keys.closeSession)} label="close session" />
      <HintRow keys={formatChord(keys.sessionSwitcher)} label="session switcher" />
      <HintRow keys={formatChord(keys.commandPalette)} label="command palette (layouts, themes)" />
      <HintRow keys={formatChord(keys.toggleTheme)} label="cycle themes" />
      <HintRow keys={formatChord(keys.copySelection)} label="copy selection" />
      <HintRow keys={formatChord(keys.quit)} label="quit mimir" />
      <box height={1} />
      <text fg={theme.fgStrong}>Workbench ({prefix} prefix)</text>
      <HintRow keys={`${prefix} S`} label="split horizontal" />
      <HintRow keys={`${prefix} V`} label="split vertical" />
      <HintRow keys={`${prefix} H J K L`} label="focus pane" />
      <HintRow keys={`${prefix} Shift+H J K L`} label="resize pane" />
      <HintRow keys={`${prefix} [ / ]`} label="scroll history" />
      <HintRow keys={`${prefix} G / Shift+G`} label="oldest / newest" />
      <HintRow keys={`${prefix} N / P`} label="next / previous session" />
      <HintRow keys={`${prefix} W`} label="session switcher" />
      <HintRow keys={`${prefix} R`} label="rename session" />
      <HintRow keys={`${prefix} Q`} label="close pane" />
      <HintRow keys={`${prefix} ${prefix}`} label="send the prefix key itself to the program" />
      <HintRow keys="exit" label="close the shell's pane" />
      <HintRow keys="nvim ." label="edit the current project" />
      <HintRow keys={`${prefix} ?`} label="this overlay" />
      <box height={1} />
      <text fg={theme.fgStrong}>Modules</text>
      <HintRow keys="/" label="filter or search (Notes, Browser, Files)" />
      <HintRow keys="j k" label="move through a list" />
      <HintRow keys="Enter" label="open the selection" />
      <HintRow keys="n" label="new note (Notes)" />
      <HintRow keys="e" label="open in your editor (Notes)" />
      <HintRow keys="l · r" label="weather location · refresh (System)" />
      <HintRow keys="s · Shift+S" label="repos local parent · GitHub owner" />
      <HintRow keys="p · d · f" label="repos PRs · diff · fork page" />
      <HintRow keys="Esc" label="leave the input field" />
      <box height={1} />
      <text fg={theme.fgStrong}>Browser (tinybrowser)</text>
      <HintRow keys="click · wheel · type" label="operate the page (f focuses keys)" />
      <HintRow keys="Esc · u / · Ctrl+L" label="browser controls · address bar" />
      <HintRow keys="h l · r · o" label="back / forward · reload · Firefox" />
      <HintRow keys="t w · [ ] · 1…9" label="new / close · switch browser tabs" />
      <HintRow keys="v · Shift+V" label="reader view · refresh viewport" />
      <box height={1} />
      <text fg={theme.fgStrong}>Files</text>
      <HintRow keys="j k · Enter" label="select · open folder or file" />
      <HintRow keys="h H R · Space m" label="parent/home/root · play/sound" />
      <text fg={theme.dim}>Neovim keeps Ctrl+W for windows; the Workbench prefix is {prefix}.</text>
      <text fg={theme.dim}>? works outside the shell; inside a shell use {prefix} ?</text>
      <text fg={theme.dim}>Esc closes overlays, never your shell.</text>
    </OverlayFrame>
  );
}
