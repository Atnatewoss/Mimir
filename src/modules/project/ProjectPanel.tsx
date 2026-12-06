import type { KeyEvent } from "@opentui/core";
import { useKeyboard, useRenderer } from "@opentui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { theme } from "../../app/theme";
import { OverlayFrame } from "../../app/overlays/OverlayFrame";
import { copyText } from "../../services/clipboard/clipboard";
import { inspectProject } from "../../services/project/project";
import {
  cloneUrl,
  fetchLocalDiff,
  fetchPullRequests,
  forkUrl,
  type LocalRepo,
  type PullRequest,
} from "../../services/repos/repos";

type Mode = "repo" | "prs" | "diff";

const VISIBLE_DIFF = 14;
const VISIBLE_PRS = 10;
const WIDTH = 68;

function clip(value: string, max = WIDTH - 2): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function relativeTime(at: number): string {
  if (!at) return "—";
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 365 ? `${days}d` : `${Math.floor(days / 365)}y`;
}

export interface ProjectPanelProps {
  path: string;
  onClose: () => void;
  onOpenBrowser: (url: string) => void;
  onNotice: (message: string) => void;
}

/**
 * The Current Project in one place: working-tree state, last commit, working
 * diff and recent pull requests. Read-only by design — Mimir hands repository
 * and pull-request pages to the Browser section instead of becoming a Git
 * client. Opened from the palette and the project picker.
 */
export function ProjectPanel({ path, onClose, onOpenBrowser, onNotice }: ProjectPanelProps) {
  const renderer = useRenderer();
  const [info, setInfo] = useState<LocalRepo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("repo");
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [prIndex, setPrIndex] = useState(0);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [diff, setDiff] = useState("");
  const [diffOffset, setDiffOffset] = useState(0);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const infoId = useRef(0);
  const detailId = useRef(0);

  const loadInfo = useCallback(async () => {
    const id = ++infoId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await inspectProject(path);
      if (id === infoId.current) setInfo(result);
    } catch (cause) {
      if (id === infoId.current) setError(failure(cause));
    } finally {
      if (id === infoId.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void loadInfo();
    return () => {
      infoId.current += 1;
      detailId.current += 1;
    };
  }, [loadInfo]);

  const openUrl = useCallback(
    (url: string, label: string) => {
      if (!url) {
        onNotice(`No ${label} for this project`);
        return;
      }
      onOpenBrowser(url);
    },
    [onNotice, onOpenBrowser],
  );

  const copy = useCallback(
    async (value: string, label: string) => {
      if (!value) return;
      const result = await copyText(renderer, value);
      onNotice(result === "failed" ? "Copy failed" : `Copied ${label}`);
    },
    [onNotice, renderer],
  );

  const loadPrs = useCallback(async () => {
    if (!info?.ownerRepo) {
      onNotice("A GitHub remote is needed to list pull requests");
      return;
    }
    const id = ++detailId.current;
    setMode("prs");
    setPrLoading(true);
    setPrError(null);
    setPrs([]);
    setPrIndex(0);
    try {
      const result = await fetchPullRequests(info.ownerRepo);
      if (id === detailId.current) setPrs(result);
    } catch (cause) {
      if (id === detailId.current) setPrError(failure(cause));
    } finally {
      if (id === detailId.current) setPrLoading(false);
    }
  }, [info?.ownerRepo, onNotice]);

  const loadDiff = useCallback(async () => {
    const id = ++detailId.current;
    setMode("diff");
    setDiffLoading(true);
    setDiffError(null);
    setDiff("");
    setDiffOffset(0);
    try {
      const result = await fetchLocalDiff(path);
      if (id === detailId.current) setDiff(result);
    } catch (cause) {
      if (id === detailId.current) setDiffError(failure(cause));
    } finally {
      if (id === detailId.current) setDiffLoading(false);
    }
  }, [path]);

  const diffLines = diff.split("\n");
  const maxOffset = Math.max(0, diffLines.length - VISIBLE_DIFF);

  useKeyboard((key: KeyEvent) => {
    if (key.eventType === "release") return;
    // The panel is modal: nothing typed here belongs to the shell behind it.
    key.stopPropagation();
    const name = key.name.toLowerCase();

    if (name === "escape") {
      if (mode === "repo") onClose();
      else setMode("repo");
      return;
    }

    if (mode === "prs") {
      if (name === "j" || name === "down") setPrIndex((index) => Math.min(prs.length - 1, index + 1));
      else if (name === "k" || name === "up") setPrIndex((index) => Math.max(0, index - 1));
      else if (name === "return" && prs[prIndex]) openUrl(prs[prIndex]!.url, "pull request URL");
      return;
    }

    if (mode === "diff") {
      if (name === "j" || name === "down") setDiffOffset((offset) => Math.min(maxOffset, offset + 1));
      else if (name === "k" || name === "up") setDiffOffset((offset) => Math.max(0, offset - 1));
      else if (name === "g" && key.shift) setDiffOffset(maxOffset);
      else if (name === "g") setDiffOffset(0);
      return;
    }

    switch (name) {
      case "p":
        void loadPrs();
        break;
      case "d":
        void loadDiff();
        break;
      case "f":
        openUrl(info?.remoteUrl ? forkUrl(info.remoteUrl) : "", "GitHub remote");
        break;
      case "o":
      case "return":
        openUrl(info?.remoteUrl ?? "", "GitHub remote");
        break;
      case "y":
        void copy(path, "path");
        break;
      case "c":
        void copy(info?.remoteUrl ? cloneUrl(info.remoteUrl) : "", "clone URL");
        break;
      case "r":
        void loadInfo();
        onNotice("Project refreshed");
        break;
      default:
        break;
    }
  });

  const name = info?.name ?? path.split("/").filter(Boolean).at(-1) ?? path;
  const branch = info?.branch ?? "—";

  return (
    <OverlayFrame title={`project · ${clip(name, 30)}`} width={WIDTH}>
      <box flexDirection="row" height={1}>
        <text fg={theme.fgStrong}>{clip(name, 34)}</text>
        <box flexGrow={1} />
        {loading ? (
          <text fg={theme.muted}>reading git…</text>
        ) : (
          <text fg={theme.fg}>
            {clip(branch, 24)}
            {info?.dirty ? <span fg={theme.danger}> ● dirty</span> : <span fg={theme.dim}> clean</span>}
          </text>
        )}
      </box>
      <text fg={theme.dim}>{clip(path)}</text>

      {error ? <text fg={theme.danger}>{clip(error)}</text> : null}

      {mode === "repo" ? (
        <>
          <box height={1} />
          {info ? (
            <>
              <text fg={theme.dim}>
                {info.ahead > 0 ? `↑${info.ahead} ahead ` : ""}
                {info.behind > 0 ? `↓${info.behind} behind ` : ""}
                {info.ahead === 0 && info.behind === 0 ? "in sync with its upstream" : ""}
              </text>
              <box height={1} />
              {info.lastCommit ? (
                <>
                  <text fg={theme.fg}>{clip(info.lastCommit.subject)}</text>
                  <text fg={theme.dim}>
                    {clip(info.lastCommit.author, 22)} · {relativeTime(info.lastCommit.at)} · {info.lastCommit.hash}
                  </text>
                </>
              ) : (
                <text fg={theme.dim}>No commits yet.</text>
              )}
              <box height={1} />
              {info.originUrl ? (
                <text fg={theme.muted}>{clip(info.originUrl)}</text>
              ) : (
                <text fg={theme.dim}>No origin remote; this is a local working directory.</text>
              )}
            </>
          ) : null}
        </>
      ) : mode === "prs" ? (
        <>
          <box height={1} />
          <text fg={theme.fgStrong}>Pull requests</text>
          <text fg={theme.dim}>{info?.ownerRepo ?? "no GitHub remote"} · recent first</text>
          <box height={1} />
          {prLoading ? (
            <text fg={theme.muted}>Loading pull requests…</text>
          ) : prError ? (
            <text fg={theme.danger}>{clip(prError)}</text>
          ) : prs.length === 0 ? (
            <text fg={theme.dim}>No pull requests returned.</text>
          ) : (
            prs.slice(Math.max(0, prIndex - 4), Math.max(0, prIndex - 4) + VISIBLE_PRS).map((pr, position) => {
              const absolute = Math.max(0, prIndex - 4) + position;
              const selected = absolute === prIndex;
              return (
                <box key={pr.number} flexDirection="row" height={1} backgroundColor={selected ? theme.surfaceSoft : undefined}>
                  <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
                  <text fg={theme.dim}>#{pr.number} </text>
                  <text fg={selected ? theme.fgStrong : theme.fg}>{clip(pr.title, 40)}</text>
                  <box flexGrow={1} />
                  <text fg={pr.state === "OPEN" ? theme.accent : theme.dim}>
                    {pr.isDraft ? "draft" : pr.state.toLowerCase()}
                  </text>
                </box>
              );
            })
          )}
        </>
      ) : (
        <>
          <box height={1} />
          <text fg={theme.fgStrong}>Working tree</text>
          <text fg={theme.dim}>{branch} · unstaged and staged changes</text>
          <box height={1} />
          {diffLoading ? (
            <text fg={theme.muted}>Reading git diff…</text>
          ) : diffError ? (
            <text fg={theme.danger}>{clip(diffError)}</text>
          ) : (
            diffLines.slice(diffOffset, diffOffset + VISIBLE_DIFF).map((line, index) => {
              const color =
                line.startsWith("+") && !line.startsWith("+++")
                  ? theme.accent
                  : line.startsWith("-") && !line.startsWith("---")
                    ? theme.danger
                    : /^(STATUS|UNSTAGED|STAGED|PATCH)$/.test(line)
                      ? theme.fgStrong
                      : theme.muted;
              return (
                <text key={`${diffOffset + index}`} fg={color}>
                  {clip(line)}
                </text>
              );
            })
          )}
        </>
      )}

      <box height={1} />
      <text fg={theme.dim}>
        {mode === "prs"
          ? "j/k move · Enter open in Browser · Esc back"
          : mode === "diff"
            ? "j/k scroll · g/G top/bottom · Esc back"
            : "o open · p pull requests · d diff · f fork · y path · c clone · r refresh"}
      </text>
      <text fg={theme.dim}>{mode === "repo" ? "Esc closes the panel" : "Esc goes back one level"}</text>
    </OverlayFrame>
  );
}
