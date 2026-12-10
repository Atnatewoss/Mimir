import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { TextareaRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import { theme } from "../../app/theme";
import { configIssues } from "../../core/config-check";
import { normalizeConfig, type MimirConfig } from "../../core/config";
import { configPath } from "../../services/config/store";

/**
 * In-app config editing.
 *
 * The editor shows the file as it is on disk, so comments-in-spirit formatting
 * and any extra keys survive a save. Saving validates the JSON first; a chord
 * collision or an unknown key is reported but does not block the write, because
 * the running app already falls back to defaults for anything unusable. The
 * config watcher applies the change immediately after the write.
 */

interface ConfigViewProps {
  active: boolean;
  config: MimirConfig;
  onNotice: (message: string) => void;
}

function readConfigText(): string | null {
  try {
    return readFileSync(configPath(), "utf8");
  } catch {
    return null;
  }
}

export function ConfigView({ active, config, onNotice }: ConfigViewProps) {
  const { width, height } = useModuleSize(active);
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const editorRef = useRef<TextareaRenderable | null>(null);
  const path = configPath();

  const load = useCallback(() => {
    const raw = readConfigText();
    const fallback = `${JSON.stringify(config, null, 2)}\n`;
    setText(raw ?? fallback);
    setLoaded(true);
    setDirty(false);
    setError(null);
    setIssues(raw ? [] : ["The file is missing; this is the default config. Ctrl+S writes it."]);
    setRevision((value) => value + 1);
  }, [config]);

  useEffect(() => {
    load();
    // Reload when the section becomes visible again; the file may have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const save = useCallback(() => {
    const raw = editorRef.current?.plainText ?? text;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(`Invalid JSON: ${message}`);
      onNotice("Config not saved: invalid JSON");
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setError("The config must be a JSON object.");
      onNotice("Config not saved");
      return;
    }
    const normalized = normalizeConfig(parsed);
    const found = configIssues(normalized);
    setIssues(found);
    try {
      // Write the user's own text: extra keys and formatting stay theirs. Use a
      // temp file so a crash mid-save cannot truncate the config.
      mkdirSync(dirname(path), { recursive: true });
      const temporary = `${path}.tmp`;
      writeFileSync(temporary, raw.endsWith("\n") ? raw : `${raw}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(temporary, path);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(`Could not write ${path}: ${message}`);
      onNotice("Config not saved");
      return;
    }
    setError(null);
    setDirty(false);
    setText(readConfigText() ?? raw);
    setRevision((value) => value + 1);
    onNotice(found.length > 0 ? `Saved with ${found.length} warning${found.length === 1 ? "" : "s"}` : "Config saved");
  }, [onNotice, path, text]);

  const revert = useCallback(() => {
    load();
    onNotice("Config reloaded from disk");
  }, [load, onNotice]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    if ((key.ctrl || key.meta) && name === "s") {
      key.stopPropagation();
      save();
      return;
    }
    if (name === "r" && !dirty) {
      key.stopPropagation();
      revert();
    }
  });

  if (!loaded) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.muted}>Reading the config…</text>
      </box>
    );
  }

  const editorHeight = Math.max(8, height - 10);

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Settings</text>
        <box width={2} />
        <text fg={theme.dim}>{path}</text>
        <box flexGrow={1} />
        <text fg={dirty ? theme.accent : theme.dim}>{dirty ? "unsaved" : "on disk"}</text>
      </box>
      <text fg={theme.muted} flexShrink={0}>
        Ctrl+S validates and saves · r reload from disk · changes apply without a restart
      </text>

      <box height={1} flexShrink={0} />

      {error ? <text fg={theme.danger}>{error.slice(0, Math.max(20, width - 6))}</text> : null}
      {issues.length > 0 ? (
        <box flexDirection="column" flexShrink={0}>
          {issues.slice(0, 3).map((issue) => (
            <text key={issue} fg={theme.warning ?? theme.accent}>
              ! {issue.slice(0, Math.max(20, width - 8))}
            </text>
          ))}
          {issues.length > 3 ? <text fg={theme.dim}>… {issues.length - 3} more</text> : null}
        </box>
      ) : null}

      <box
        border
        borderStyle="rounded"
        borderColor={dirty ? theme.borderActive : theme.border}
        flexGrow={1}
        minHeight={1}
        paddingLeft={1}
        paddingRight={1}
      >
        <textarea
          key={`config-${revision}`}
          ref={editorRef}
          flexGrow={1}
          height={editorHeight}
          initialValue={text}
          focused
          wrapMode="word"
          backgroundColor={theme.bg}
          focusedBackgroundColor={theme.bg}
          textColor={theme.fg}
          focusedTextColor={theme.fg}
          cursorColor={theme.accent}
          onContentChange={() => {
            // The initial mount also fires a change; only a real difference counts.
            const value = editorRef.current?.plainText ?? "";
            setDirty(value !== text);
          }}
        />
      </box>

      <box height={1} flexShrink={0} />
      <text fg={theme.dim}>Unknown keys are ignored by the running app; --check-config reports the same warnings.</text>
      <box height={1} flexShrink={0} />
    </box>
  );
}
