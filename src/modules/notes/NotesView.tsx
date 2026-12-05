import { RGBA, SyntaxStyle, type InputRenderable, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard, useRenderer } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { editorThemeArgs } from "../../services/editor/theme";
import { resolveEditor } from "../../services/integrations/editor";
import {
  createNote,
  listNotes,
  notePreview,
  notesDirectory,
  type NoteEntry,
} from "../../services/notes/notes";

/** One syntax style per renderer; Markdown needs it for inline code and fences. */
const syntaxStyles = new WeakMap<object, SyntaxStyle>();

function syntaxStyleFor(renderer: ReturnType<typeof useRenderer>): SyntaxStyle {
  const existing = syntaxStyles.get(renderer);
  if (existing) return existing;
  const created = SyntaxStyle.fromStyles(
    {
      default: { fg: RGBA.fromHex(theme.fg) },
      keyword: { fg: RGBA.fromHex(theme.accent), bold: true },
      string: { fg: RGBA.fromHex("#9ece6a") },
      comment: { fg: RGBA.fromHex(theme.muted), italic: true },
      number: { fg: RGBA.fromHex("#e0af68") },
    },
    renderer.nativeScene!,
  );
  syntaxStyles.set(renderer, created);
  return created;
}

/**
 * Native module: notes are Markdown files on disk. Mimir lists, previews and
 * creates them; editing is handed to the user's editor, which opens in a real
 * terminal pane.
 */
export function NotesView({ active, config, workspace, onNotice, onHelp, onOpenTerminal }: ModuleProps) {
  const directory = useMemo(() => notesDirectory(config.notes.directory), [config.notes.directory]);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [selected, setSelected] = useState(0);
  const [preview, setPreview] = useState("");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<InputRenderable | null>(null);
  const previewRef = useRef<ScrollBoxRenderable | null>(null);
  const renderer = useRenderer();
  const syntaxStyle = useMemo(() => syntaxStyleFor(renderer), [renderer]);

  const refresh = useCallback(
    (keepPath?: string) => {
      const next = listNotes(directory);
      setNotes(next);
      setSelected((current) => {
        if (keepPath) {
          const found = next.findIndex((note) => note.path === keepPath);
          if (found >= 0) return found;
        }
        return Math.min(current, Math.max(0, next.length - 1));
      });
    },
    [directory],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!active) return;
    refresh();
  }, [active, refresh]);

  const current = notes[selected];

  useEffect(() => {
    if (!current) {
      setPreview("");
      return;
    }
    const text = notePreview(current.path);
    setPreview(text);
    previewRef.current?.scrollTo(0);
  }, [current]);

  useEffect(() => {
    if (creating && active) inputRef.current?.focus();
  }, [creating, active]);

  useEffect(() => {
    if (!active) inputRef.current?.blur();
  }, [active]);

  const openInEditor = useCallback(
    (note: NoteEntry | undefined) => {
      if (!note) return;
      const editor = resolveEditor(config.editor.command);
      if (!editor) {
        onNotice("No editor found — set $EDITOR or editor.command");
        return;
      }
      workspace.openCommand(editor.command, [...editor.args, ...editorThemeArgs(editor.command), note.path], {
        cwd: directory,
        title: note.name,
      });
      onOpenTerminal();
      onNotice(`Opened ${note.name} in ${editor.command}`);
    },
    [config.editor.command, directory, onNotice, onOpenTerminal, workspace],
  );

  const submitDraft = useCallback(
    (submitted?: string) => {
    const title = (submitted ?? draft).trim();
    if (title.length === 0) return;
    const created = createNote(directory, title);
    setDraft("");
    setCreating(false);
    if (!created) {
      onNotice("Could not create the note");
      return;
    }
    refresh(created.path);
    onNotice(`Created ${created.name}`);
    },
    [draft, directory, onNotice, refresh],
  );

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (creating) {
      if (name === "escape") {
        key.stopPropagation();
        setCreating(false);
        setDraft("");
      }
      return;
    }

    if (name === "?") {
      key.stopPropagation();
      onHelp();
      return;
    }
    if (name === "n") {
      key.stopPropagation();
      setCreating(true);
      return;
    }
    if (name === "j" || name === "down") {
      key.stopPropagation();
      setSelected((index) => Math.min(notes.length - 1, index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      key.stopPropagation();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "g" && key.shift) {
      key.stopPropagation();
      setSelected(Math.max(0, notes.length - 1));
      return;
    }
    if (name === "g") {
      key.stopPropagation();
      setSelected(0);
      return;
    }
    if (name === "return" || name === "e") {
      key.stopPropagation();
      openInEditor(current);
      return;
    }
    if (name === "r") {
      key.stopPropagation();
      refresh(current?.path);
      return;
    }
    if (key.shift && (name === "j" || name === "k")) {
      key.stopPropagation();
      previewRef.current?.scrollBy(name === "j" ? 3 : -3);
    }
  });

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Notes</text>
        <box width={2} />
        <text fg={theme.dim}>{directory}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>n new · e edit · r refresh · ? keys</text>
      </box>

      {creating ? (
        <box flexDirection="row" height={1} flexShrink={0} paddingTop={1}>
          <text fg={theme.accent}>New note </text>
          <input
            ref={inputRef}
            flexGrow={1}
            value={draft}
            placeholder="Title, then Enter"
            onInput={(value) => setDraft(value)}
            onSubmit={(value) => submitDraft(value)}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
        </box>
      ) : (
        <box height={1} flexShrink={0} />
      )}

      <box flexDirection="row" flexGrow={1} paddingTop={1}>
        <box flexDirection="column" width={34} flexShrink={0} paddingRight={2}>
          {notes.length === 0 ? (
            <text fg={theme.muted}>No notes yet. Press n to write one.</text>
          ) : (
            notes.map((note, index) => {
              const isSelected = index === selected;
              return (
                <box
                  key={note.path}
                  flexDirection="column"
                  backgroundColor={isSelected ? theme.surfaceSoft : undefined}
                  paddingLeft={1}
                  onMouseDown={() => setSelected(index)}
                >
                  <text fg={isSelected ? theme.fgStrong : theme.fg}>
                    {isSelected ? "▌ " : "  "}
                    {note.name}
                  </text>
                </box>
              );
            })
          )}
        </box>

        <box flexGrow={1} flexDirection="column" paddingLeft={2} minWidth={1}>
          {current ? (
            <>
              <text fg={theme.dim}>{current.path}</text>
              <box height={1} />
              <scrollbox ref={previewRef} flexGrow={1} scrollY>
                <markdown content={preview} syntaxStyle={syntaxStyle} fg={theme.fg} bg={theme.bg} />
              </scrollbox>
            </>
          ) : (
            <text fg={theme.dim}>Markdown files live in {directory}.</text>
          )}
        </box>
      </box>
    </box>
  );
}
