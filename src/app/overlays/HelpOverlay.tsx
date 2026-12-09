import type { ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useRef } from "react";
import { formatChord, type MimirConfig } from "../../core/config";
import { TOP_TABS } from "../../types/tab";
import { theme } from "../theme";
import { HintRow, OverlayFrame } from "./OverlayFrame";

export interface HelpOverlayProps {
  config: MimirConfig;
  /** Terminal height. The list scrolls when the sections do not fit. */
  height: number;
}

/**
 * Keys are grouped the way the app is: global first, then each top tab in bar
 * order, then the palette-only sections. The list is longer than most terminals,
 * so it scrolls instead of clipping the last sections.
 */
export function HelpOverlay({ config, height }: HelpOverlayProps) {
  const keys = config.keyboard;
  const prefix = formatChord(config.terminal.prefix);
  const scroll = useRef<ScrollBoxRenderable | null>(null);
  // Border and padding take five rows; keep at least a few rows of list.
  const rows = Math.max(6, height - 6);
  const page = Math.max(2, rows - 2);

  useKeyboard((key) => {
    if (key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const step =
      name === "down" || name === "j"
        ? 1
        : name === "up" || name === "k"
          ? -1
          : name === "pagedown"
            ? page
            : name === "pageup"
              ? -page
              : 0;
    if (!step) return;
    key.stopPropagation();
    scroll.current?.scrollBy(step);
  });

  return (
    <OverlayFrame title="keys" width={68}>
      <scrollbox ref={scroll} height={rows} flexShrink={0} scrollY>
        <text fg={theme.fgStrong}>Global</text>
        <HintRow keys={formatChord(keys.nextTab)} label="next tab" />
        <HintRow keys={formatChord(keys.prevTab)} label="previous tab" />
        <HintRow keys={`Alt+1 … Alt+${TOP_TABS.length}`} label="go to top tab (Alt+1 is Terminal)" />
        <HintRow keys="Ctrl+Tab · Ctrl+Shift+Tab" label="next / previous top tab" />
        <HintRow keys={formatChord(keys.commandPalette)} label="palette: actions, sections, themes, identities" />
        <HintRow keys={formatChord(keys.toggleTheme)} label="cycle themes" />
        <HintRow keys={formatChord(keys.settings)} label="settings (outside the top bar)" />
        <HintRow keys={formatChord(keys.stickyNote)} label="daily note: open or minimize" />
        <HintRow keys={formatChord(keys.focusTimer)} label="focus timer: open or minimize" />
        <HintRow keys={formatChord(keys.newSession)} label="new session" />
        <HintRow keys={formatChord(keys.closeSession)} label="close session" />
        <HintRow keys={formatChord(keys.sessionSwitcher)} label="session switcher" />
        <HintRow keys={formatChord(keys.copySelection)} label="copy selection" />
        <HintRow keys={formatChord(keys.quit)} label="quit mimir" />
        <HintRow keys="? · Esc" label="this help · close an overlay or leave a field" />
        <HintRow keys="↑ ↓ · PgUp PgDn" label="scroll this list" />

        <box height={1} />
        <text fg={theme.fgStrong}>Daily note</text>
        <HintRow keys={formatChord(keys.stickyNote)} label="open or minimize the panel" />
        <HintRow keys="Ctrl+S" label="write the file now (it also auto-saves)" />

        <box height={1} />
        <text fg={theme.fgStrong}>Focus timer</text>
        <HintRow keys={formatChord(keys.focusTimer)} label="open or minimize the panel" />
        <HintRow keys={formatChord(keys.timerToggle)} label="start, pause, resume" />
        <HintRow keys={`${formatChord(keys.timerSkip)} · ${formatChord(keys.timerReset)}`} label="skip to the next session · reset" />

        <box height={1} />
        <text fg={theme.fgStrong}>Terminal</text>
        <HintRow keys={`${prefix} S / V`} label="split horizontal / vertical" />
        <HintRow keys={`${prefix} H J K L`} label="focus pane" />
        <HintRow keys={`${prefix} Shift+H J K L`} label="resize pane" />
        <HintRow keys={`${prefix} [ / ]`} label="scroll history" />
        <HintRow keys={`${prefix} G / Shift+G`} label="oldest / newest" />
        <HintRow keys={`${prefix} N / P`} label="next / previous session" />
        <HintRow keys={`${prefix} W`} label="session switcher" />
        <HintRow keys={`${prefix} R`} label="rename session" />
        <HintRow keys={`${prefix} Q`} label="close pane" />
        <HintRow keys={`${prefix} ${prefix}`} label="send the prefix key itself to the program" />
        <HintRow keys={`${prefix} ?`} label="this overlay" />
        <HintRow keys="exit" label="close the shell's pane" />
        <HintRow keys="nvim ." label="edit the current project" />

        <box height={1} />
        <text fg={theme.fgStrong}>System</text>
        <HintRow keys="[ / ]" label="previous / next view" />
        <HintRow keys="l" label="weather location" />
        <HintRow keys="p · n" label="Processes · Network" />
        <HintRow keys="r" label="refresh machine details and weather" />

        <box height={1} />
        <text fg={theme.fgStrong}>Screen time</text>
        <HintRow keys="Tab" label="today / session / history" />
        <HintRow keys="j k" label="previous / next day (history)" />
        <box height={1} />
        <text fg={theme.fgStrong}>Processes</text>
        <HintRow keys="j k · /" label="move · filter" />
        <HintRow keys="s · r" label="cycle sort · sample again" />
        <HintRow keys="g · Shift+G" label="first · last row" />

        <box height={1} />
        <text fg={theme.fgStrong}>Containers</text>
        <HintRow keys="j k · /" label="move · filter" />
        <HintRow keys="a · s" label="all/running · start or stop" />
        <HintRow keys="p · R" label="pause or resume · restart" />
        <HintRow keys="x · e" label="remove (asks first) · shell inside" />
        <HintRow keys="l · r" label="lazydocker · refresh" />

        <box height={1} />
        <text fg={theme.fgStrong}>Files</text>
        <HintRow keys="j k · Enter" label="move · open folder or file" />
        <HintRow keys="h H R · l" label="parent · home · root · open" />
        <HintRow keys="/ · r" label="filter · reload" />
        <HintRow keys="o · ." label="open in its app · open in $EDITOR" />
        <HintRow keys="Space · m" label="play/pause video · mute" />

        <box height={1} />
        <text fg={theme.fgStrong}>Browser</text>
        <HintRow keys="Esc · u / · Ctrl+L" label="close a menu · address bar" />
        <HintRow keys="h l · r · o" label="back / forward · reload · open in a browser" />
        <HintRow keys="t w · [ ] · 1…9" label="new / close tab · switch tabs" />
        <HintRow keys="j k · ↵" label="step through links · follow one" />
        <HintRow keys="←→↑↓ · ↵" label="shortcuts on the new tab · open one" />
        <HintRow keys="Shift+P · a" label="pin a shortcut · all bookmarks" />

        <box height={1} />
        <text fg={theme.fgStrong}>Notes</text>
        <HintRow keys="p · w" label="Personal · Work" />
        <HintRow keys="d · t · a · m" label="journal · today · attendance · meetings (in their space)" />
        <HintRow keys="j k · g G" label="move · first / last" />
        <HintRow keys="Enter / e · n" label="edit in place · new note" />
        <HintRow keys="f" label="choose the folder the notebook reads" />
        <HintRow keys="i · o" label="clock in · clock out now (Work timesheet)" />
        <HintRow keys="Shift+I · Shift+O" label="clock in or out at a time you type" />
        <HintRow keys="[ ]" label="previous / next month, week or meeting" />
        <HintRow keys="l · Shift+P" label="open the note's link · set the Personal password" />
        <HintRow keys="o · x" label="open in its app · open in $EDITOR" />
        <HintRow keys="Ctrl+S · Esc" label="save · leave the editor" />
        <HintRow keys="r" label="refresh the clock, the list and the totals" />

        <box height={1} />
        <text fg={theme.fgStrong}>Movies</text>
        <HintRow keys="/ · s" label="search · series on / off" />
        <HintRow keys="Tab · j k h l" label="collection · move through posters" />
        <HintRow keys="Enter" label="find a stream, then mpv plays" />
        <HintRow keys="Ctrl+Alt+X" label="stop the player and picker" />
        <HintRow keys="Esc" label="leave a search field" />

        <box height={1} />
        <text fg={theme.fgStrong}>Identities (Alt+P)</text>
        <HintRow keys="n · e" label="new account · edit" />
        <HintRow keys="f · d" label="favorite · delete" />
        <HintRow keys="o · c" label="open URL or mail · copy handle" />
        <HintRow keys="/ · Esc" label="filter · leave the field" />
        <HintRow keys="Tab · 1 2 3" label="Accounts · AI Models · Settings" />
        <HintRow keys="Ctrl+S" label="save an account form" />

        <box height={1} />
        <text fg={theme.fgStrong}>Settings (Ctrl+,)</text>
        <HintRow keys="Ctrl+S" label="validate and save the config" />
        <HintRow keys="r" label="reload the file from disk" />
        <HintRow keys="Esc" label="leave the editor" />

        <box height={1} />
        <text fg={theme.fgStrong}>Kanban</text>
        <HintRow keys="h l · j k" label="columns · tasks" />
        <HintRow keys="Space · x" label="move status · mark done" />
        <HintRow keys="n · e · t" label="new · title · comma-separated tags" />
        <HintRow keys="Esc" label="close" />

        <box height={1} />
        <text fg={theme.fgStrong}>Vault (Alt+P)</text>
        <HintRow keys="j k · /" label="move · filter" />
        <HintRow keys="Enter · u · t" label="copy password · username · TOTP" />
        <HintRow keys="l · r" label="lock · refresh" />
        <HintRow keys="Esc" label="back to the list, then close" />

        <box height={1} />
        <text fg={theme.dim}>
          Top tabs: Terminal, System (Overview, Processes, Containers, Network), Files, Browser, Notes, Movies.
        </text>
        <text fg={theme.dim}>Identities and Settings open from the palette; Vault, Projects, Kanban are palette panels.</text>
        <text fg={theme.dim}>? works outside the shell; inside a shell use {prefix} ?</text>
        <text fg={theme.dim}>Esc closes overlays, never your shell.</text>
      </scrollbox>
    </OverlayFrame>
  );
}
