import {
  RGBA,
  SyntaxStyle,
  type InputRenderable,
  type ScrollBoxRenderable,
  type TextareaRenderable,
} from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { editorThemeArgs } from "../../services/editor/theme";
import { openExternal } from "../../services/integrations/exec";
import { resolveEditor } from "../../services/integrations/editor";
import {
  createNote,
  formatNoteDate,
  formatNoteTime,
  isEditableNote,
  listNotes,
  noteFormatLabel,
  notePreview,
  notesDirectory,
  readNote,
  saveNote,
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

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Native module: notes are ordinary files on disk.
 *
 * Markdown and plain text open in an in-place editor; PDFs, Word documents,
 * drawings and images are listed with their dates and handed to the desktop
 * application that owns the format, so the file is never mangled by a text
 * editor. The `$EDITOR` handoff stays available for a full Neovim session.
 */
export function NotesView({ active, config, workspace, onNotice, onHelp, onOpenTerminal }: ModuleProps) {
  const directory = useMemo(() => notesDirectory(config.notes.directory), [config.notes.directory]);
  const { width, height } = useModuleSize(active);
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [selected, setSelected] = useState(0);
  const [preview, setPreview] = useState("");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<NoteEntry | null>(null);
  const [dirty, setDirty] = useState(false);
  const inputRef = useRef<InputRenderable | null>(null);
  const editorRef = useRef<TextareaRenderable | null>(null);
  const previewRef = useRef<ScrollBoxRenderable | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const renderer = useRenderer();
  const syntaxStyle = useMemo(() => syntaxStyleFor(renderer), [renderer]);

  const wide = width >= 96;
  const listWidth = wide ? Math.max(26, Math.min(38, Math.floor(width * 0.26))) : 22;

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

  const current = notes[Math.min(selected, Math.max(0, notes.length - 1))];

  useEffect(() => {
    if (!current) {
      setPreview("");
      return;
    }
    if (isEditableNote(current.format)) {
      setPreview(notePreview(current.path));
      previewRef.current?.scrollTo(0);
    } else {
      setPreview("");
    }
  }, [current]);

  useEffect(() => {
    if (creating && active) inputRef.current?.focus();
    else inputRef.current?.blur();
  }, [creating, active]);

  useEffect(() => {
    if (!active) return;
    if (!current) return;
    listRef.current?.scrollChildIntoView(`note-${selected}`, { align: "nearest" });
  }, [active, selected, current]);

  const openExternalNote = useCallback(
    (note: NoteEntry | undefined) => {
      if (!note) return;
      if (openExternal(note.path)) onNotice(`Opened ${note.fileName} in its app`);
      else onNotice(`No application is available for ${note.fileName}`);
    },
    [onNotice],
  );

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
      onNotice(`Opened ${note.fileName} in ${editor.command}`);
    },
    [config.editor.command, directory, onNotice, onOpenTerminal, workspace],
  );

  const startEditing = useCallback(
    (note: NoteEntry | undefined) => {
      if (!note) return;
      if (!isEditableNote(note.format)) {
        openExternalNote(note);
        return;
      }
      setEditing(note);
      setDirty(false);
    },
    [openExternalNote],
  );

  const saveEditing = useCallback(() => {
    if (!editing) return;
    const text = editorRef.current?.plainText ?? "";
    if (!saveNote(editing.path, text)) {
      onNotice(`Could not save ${editing.fileName}`);
      return;
    }
    setDirty(false);
    setEditing(null);
    refresh(editing.path);
    onNotice(`Saved ${editing.fileName}`);
  }, [editing, onNotice, refresh]);

  const cancelEditing = useCallback(() => {
    setEditing(null);
    setDirty(false);
  }, []);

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
      setEditing(created);
      setDirty(false);
      onNotice(`Created ${created.fileName}`);
    },
    [directory, draft, onNotice, refresh],
  );

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();

    if (editing) {
      if (name === "escape") {
        key.stopPropagation();
        if (dirty) {
          onNotice("Unsaved changes discarded");
        }
        cancelEditing();
        return;
      }
      if ((key.ctrl || key.meta) && name === "s") {
        key.stopPropagation();
        saveEditing();
      }
      return;
    }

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
      startEditing(current);
      return;
    }
    if (name === "o") {
      key.stopPropagation();
      openExternalNote(current);
      return;
    }
    if (name === "x") {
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

  const meta = current
    ? [
        noteFormatLabel(current.format),
        formatNoteDate(current.modifiedAt),
        formatNoteTime(current.modifiedAt),
        sizeLabel(current.size),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const editorHeight = Math.max(6, height - 11);

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Notes</text>
        <box width={2} />
        <text fg={theme.dim}>{clip(directory, Math.max(18, width - 46))}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{notes.length} items</text>
      </box>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.dim}>
          {editing
            ? `editing ${editing.fileName}${dirty ? " · unsaved" : " · saved"}`
            : "e edit · o open in its app · x $EDITOR · n new"}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{editing ? "Ctrl+S save · Esc close" : "? keys"}</text>
      </box>

      {creating ? (
        <box flexDirection="row" height={1} flexShrink={0}>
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

      <box flexDirection="row" flexGrow={1} minHeight={1}>
        <box flexDirection="column" width={listWidth} flexShrink={0} paddingRight={2}>
          {notes.length === 0 ? (
            <text fg={theme.muted}>No notes yet. Press n to write one.</text>
          ) : (
            <scrollbox ref={listRef} flexGrow={1} scrollY>
              {notes.map((note, index) => {
                const isSelected = index === selected;
                return (
                  <box
                    key={note.path}
                    id={`note-${index}`}
                    flexDirection="column"
                    backgroundColor={isSelected ? theme.surface : undefined}
                    paddingLeft={1}
                    onMouseDown={() => {
                      setSelected(index);
                      if (editing) cancelEditing();
                    }}
                  >
                    <text fg={isSelected ? theme.fgStrong : theme.fg}>
                      {isSelected ? "▌ " : "  "}
                      {clip(note.name, listWidth - 3)}
                    </text>
                    <text fg={theme.dim}>
                      {"   "}
                      {formatNoteDate(note.modifiedAt)}
                      {note.format === "document" || note.format === "drawing" || note.format === "image"
                        ? ` · ${noteFormatLabel(note.format)}`
                        : ""}
                    </text>
                  </box>
                );
              })}
            </scrollbox>
          )}
        </box>

        <box flexGrow={1} flexDirection="column" minWidth={1} paddingLeft={2}>
          {current ? (
            <>
              <text fg={theme.fgStrong}>{clip(current.fileName, Math.max(16, width - listWidth - 8))}</text>
              <text fg={theme.dim}>{meta}</text>
              <box height={1} flexShrink={0} />
              {editing && editing.path === current.path ? (
                <textarea
                  key={editing.path}
                  ref={editorRef}
                  flexGrow={1}
                  height={editorHeight}
                  initialValue={readNote(editing.path) ?? ""}
                  focused
                  wrapMode="word"
                  backgroundColor={theme.bg}
                  focusedBackgroundColor={theme.bg}
                  textColor={theme.fg}
                  focusedTextColor={theme.fg}
                  cursorColor={theme.accent}
                  onContentChange={() => setDirty(true)}
                />
              ) : isEditableNote(current.format) ? (
                <scrollbox ref={previewRef} flexGrow={1} scrollY>
                  {current.format === "markdown" ? (
                    <markdown content={preview} syntaxStyle={syntaxStyle} fg={theme.fg} bg={theme.bg} />
                  ) : (
                    <text fg={theme.fg} wrapMode="word">
                      {preview}
                    </text>
                  )}
                </scrollbox>
              ) : (
                <BinaryNote note={current} onOpen={() => openExternalNote(current)} onEditor={() => openInEditor(current)} />
              )}
            </>
          ) : (
            <text fg={theme.dim}>Notes live in {directory}.</text>
          )}
        </box>
      </box>
    </box>
  );
}

function BinaryNote({ note, onOpen, onEditor }: { note: NoteEntry; onOpen: () => void; onEditor: () => void }) {
  return (
    <box flexDirection="column" border borderStyle="single" borderColor={theme.border} paddingLeft={2} paddingRight={2} paddingTop={1}>
      <text fg={theme.fgStrong}>
        {noteFormatLabel(note.format)} · {sizeLabel(note.size)}
      </text>
      <text fg={theme.muted}>{formatNoteDate(note.modifiedAt)} at {formatNoteTime(note.modifiedAt)}</text>
      <box height={1} />
      <text fg={theme.fg}>This format is not text, so Mimir will not edit its bytes.</text>
      <text fg={theme.muted}>
        It opens in the application registered for .{note.fileName.split(".").pop() ?? "this"} files.
      </text>
      <box height={1} />
      <box flexDirection="row" gap={3}>
        <box onMouseDown={onOpen}>
          <text fg={theme.accent}>o open in its app</text>
        </box>
        <box onMouseDown={onEditor}>
          <text fg={theme.dim}>x open $EDITOR</text>
        </box>
      </box>
      <box flexGrow={1} />
    </box>
  );
}
