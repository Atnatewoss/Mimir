import type { InputRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { listProjectFiles } from "../../services/editor/project-files";
import { editorAccent, editorThemeArgs } from "../../services/editor/theme";
import { resolveEditor } from "../../services/integrations/editor";
import { homedir } from "node:os";
import { basename } from "node:path";

/**
 * Integration: Neovim is the editor. Mimir picks the file and opens it in a
 * terminal pane, so the real editor with the user's real configuration runs.
 */
export function EditorView({ active, config, workspace, onNotice, onHelp, onOpenTerminal }: ModuleProps) {
  const root = useMemo(() => {
    if (config.editor.root === "auto") return process.cwd();
    return config.editor.root.replace(/^~(?=$|\/)/, homedir());
  }, [config.editor.root]);

  const [files, setFiles] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [inputFocused, setInputFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<InputRenderable | null>(null);

  const reload = useCallback(() => {
    setLoading(true);
    setFiles(listProjectFiles(root));
    setSelected(0);
    setLoading(false);
  }, [root]);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    if (!active && inputFocused) {
      setInputFocused(false);
      inputRef.current?.blur();
    }
  }, [active, inputFocused]);

  useEffect(() => {
    if (inputFocused && active) inputRef.current?.focus();
  }, [inputFocused, active]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return files.slice(0, 300);
    return files
      .filter((file) => file.toLowerCase().includes(needle))
      .slice(0, 300);
  }, [files, query]);

  const current = filtered[selected];

  const open = useCallback(
    (file: string | undefined) => {
      if (!file) return;
      const editor = resolveEditor(config.editor.command);
      if (!editor) {
        onNotice("No editor found — set $EDITOR or editor.command");
        return;
      }
      workspace.openCommand(editor.command, [...editor.args, ...editorThemeArgs(editor.command), file], {
        cwd: root,
        title: basename(file),
      });
      onOpenTerminal();
      onNotice(`Opened ${file} in ${editor.command}`);
    },
    [config.editor.command, onNotice, onOpenTerminal, root, workspace],
  );

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (inputFocused) {
      if (name === "escape") {
        key.stopPropagation();
        setInputFocused(false);
        inputRef.current?.blur();
      }
      return;
    }

    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "/") {
      key.stopPropagation();
      setInputFocused(true);
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((index) => Math.min(Math.max(0, filtered.length - 1), index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "return" || name === "e") {
      key.stopPropagation();
      open(current);
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      reload();
    }
  });

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Editor</text>
        <box width={2} />
        <text fg={theme.dim}>
          {root} · {files.length} files
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>/ filter · e opens in the editor</text>
      </box>

      <box height={1} />
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={editorAccent}>› </text>
        <input
          ref={inputRef}
          flexGrow={1}
          value={query}
          focused={inputFocused}
          placeholder="Filter files"
          onInput={setQuery}
          onSubmit={() => {
            setInputFocused(false);
            inputRef.current?.blur();
            open(filtered[0]);
          }}
          backgroundColor={theme.bg}
          focusedTextColor={theme.fg}
          cursorColor={editorAccent}
        />
      </box>

      <box height={1} />
      <box flexDirection="column" flexGrow={1}>
        {loading ? (
          <text fg={theme.muted}>Reading project files…</text>
        ) : filtered.length === 0 ? (
          <text fg={theme.muted}>No files match.</text>
        ) : (
          filtered.map((file, index) => {
            const isSelected = index === selected;
            return (
              <box key={file} flexDirection="row" height={1} onMouseDown={() => setSelected(index)}>
                <text fg={isSelected ? editorAccent : theme.dim}>{isSelected ? "▌ " : "  "}</text>
                <text fg={isSelected ? theme.fgStrong : theme.fg}>{file}</text>
              </box>
            );
          })
        )}
      </box>

      <box flexShrink={0}>
        <text fg={theme.dim}>Enter launches Neovim in a terminal pane · r reload</text>
      </box>
      <box height={1} />
    </box>
  );
}
