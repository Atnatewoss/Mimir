import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { copyText } from "../../services/clipboard/clipboard";
import {
  cloneUrl,
  fetchLocalDiff,
  fetchPullRequests,
  fetchRemoteRepos,
  forkUrl,
  normalizeOwner,
  scanLocalRepos,
  type LocalRepo,
  type PullRequest,
  type RemoteRepo,
} from "../../services/repos/repos";
import { loadRepoSettings, saveRepoSettings, type RepoSettings } from "../../services/repos/store";

type Scope = "local" | "remote" | "all";
type Mode = "browse" | "root" | "owner";
type DetailMode = "repo" | "prs" | "diff";
type Item = { kind: "local"; repo: LocalRepo } | { kind: "remote"; repo: RemoteRepo };

const REPO_CACHE_MS = 60_000;

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function failure(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function relativeTime(at: number): string {
  if (!at) return "—";
  const delta = Math.max(0, Date.now() - at);
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 365) return `${days}d`;
  return `${Math.floor(days / 365)}y`;
}

function homePath(path: string, limit = 38): string {
  const home = process.env.HOME?.trim();
  let display = home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path;
  if (display.length > limit) display = `…${display.slice(display.length - limit + 1)}`;
  return display;
}

function itemKey(item: Item | null): string {
  if (!item) return "";
  return `${item.kind}:${item.kind === "local" ? item.repo.path : item.repo.nameWithOwner}`;
}

function itemUrl(item: Item | null): string {
  if (!item) return "";
  return item.kind === "local" ? item.repo.remoteUrl : item.repo.url;
}

function itemActivity(item: Item): number {
  return item.kind === "local" ? item.repo.activity : item.repo.activity;
}

function itemOwnerRepo(item: Item | null): string {
  if (!item) return "";
  return item.kind === "local" ? item.repo.ownerRepo : item.repo.nameWithOwner;
}

function matchesLocal(repo: LocalRepo, needle: string): boolean {
  return !needle || [repo.name, repo.path, repo.ownerRepo, repo.branch].join(" ").toLowerCase().includes(needle);
}

function matchesRemote(repo: RemoteRepo, needle: string): boolean {
  return !needle || [repo.nameWithOwner, repo.description, repo.language].join(" ").toLowerCase().includes(needle);
}

function scopeLabel(scope: Scope): string {
  return scope === "all" ? "All" : scope === "local" ? "Local" : "Remote";
}

/**
 * Repositories: a recent-first inventory of local checkouts and GitHub repos.
 * Local inspection uses git; remote inspection uses the authenticated gh CLI.
 * Mimir never reads a token and never mutates a repository from this view.
 */
export function ReposView({ active, onNotice, onHelp, onOpenBrowser }: ModuleProps) {
  const { width, height } = useModuleSize(active);
  const renderer = useRenderer();
  const [settings, setSettings] = useState<RepoSettings>(() => loadRepoSettings());
  const [local, setLocal] = useState<LocalRepo[]>([]);
  const [remote, setRemote] = useState<RemoteRepo[]>([]);
  const [errors, setErrors] = useState<{ local: string | null; remote: string | null }>({
    local: null,
    remote: null,
  });
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<Mode>("browse");
  const [draft, setDraft] = useState("");
  const [detailMode, setDetailMode] = useState<DetailMode>("repo");
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [prIndex, setPrIndex] = useState(0);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [diff, setDiff] = useState("");
  const [diffOffset, setDiffOffset] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const searchRef = useRef<InputRenderable | null>(null);
  const setupRef = useRef<InputRenderable | null>(null);
  const prListRef = useRef<ScrollBoxRenderable | null>(null);
  const refreshId = useRef(0);
  const detailId = useRef(0);
  const activeRef = useRef(active);
  const lastRefresh = useRef(0);
  const selectedKeyRef = useRef("");

  const wide = width >= 80;
  const listWidth = wide ? Math.max(32, Math.min(46, Math.floor(width * 0.46))) : width - 4;
  const detailWidth = wide ? Math.max(28, width - listWidth - 4) : width - 4;
  const visibleDiffLines = Math.max(6, height - 13);
  const compact = width < 100;

  const needle = query.trim().toLowerCase();
  const filteredLocal = useMemo(() => local.filter((repo) => matchesLocal(repo, needle)), [local, needle]);
  const filteredRemote = useMemo(() => remote.filter((repo) => matchesRemote(repo, needle)), [remote, needle]);
  const localItems = useMemo<Item[]>(() => filteredLocal.map((repo) => ({ kind: "local", repo })), [filteredLocal]);
  const remoteItems = useMemo<Item[]>(() => filteredRemote.map((repo) => ({ kind: "remote", repo })), [filteredRemote]);
  const items = useMemo<Item[]>(() => {
    if (scope === "local") return localItems;
    if (scope === "remote") return remoteItems;
    return [...localItems, ...remoteItems].sort((left, right) => itemActivity(right) - itemActivity(left));
  }, [localItems, remoteItems, scope]);
  const selectedItem = items[selected] ?? null;
  const selectedKey = itemKey(selectedItem);
  const selectedOwnerRepo = itemOwnerRepo(selectedItem);
  const selectedUrl = itemUrl(selectedItem);
  const selectedLocal = selectedItem?.kind === "local" ? selectedItem.repo : null;
  const selectedRemote = selectedItem?.kind === "remote" ? selectedItem.repo : null;
  const localRoot = settings.localRoot.trim();
  const owner = settings.remoteOwner.trim();
  const ownerLabel = owner ? `@${normalizeOwner(owner)}` : "your GitHub";
  const detailLines = diff.split("\n");

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const refresh = useCallback(
    async (force = false, next = settings) => {
      if (!activeRef.current) return;
      if (!force && lastRefresh.current > 0 && Date.now() - lastRefresh.current < REPO_CACHE_MS) return;
      const id = ++refreshId.current;
      setLoading(true);
      setErrors({ local: null, remote: null });

      const localTask = next.localRoot.trim()
        ? scanLocalRepos(next.localRoot)
        : Promise.resolve<LocalRepo[]>([]);
      const [localResult, remoteResult] = await Promise.allSettled([
        localTask,
        fetchRemoteRepos(next.remoteOwner),
      ]);
      if (id !== refreshId.current) return;

      if (localResult.status === "fulfilled") {
        setLocal(localResult.value);
      } else {
        setLocal([]);
        setErrors((current) => ({ ...current, local: failure(localResult.reason) }));
      }
      if (remoteResult.status === "fulfilled") {
        setRemote(remoteResult.value);
      } else {
        setRemote([]);
        setErrors((current) => ({ ...current, remote: failure(remoteResult.reason) }));
      }
      setLoading(false);
      lastRefresh.current = Date.now();
    },
    [settings],
  );

  useEffect(() => {
    activeRef.current = active;
    if (!active) {
      refreshId.current += 1;
      detailId.current += 1;
      setMode("browse");
      setSearchFocus(false);
      searchRef.current?.blur();
      setupRef.current?.blur();
      return;
    }
    void refresh(false);
    return () => {
      refreshId.current += 1;
    };
  }, [active, refresh]);

  useEffect(() => {
    if (active && searchFocus) searchRef.current?.focus();
    else searchRef.current?.blur();
  }, [active, searchFocus]);

  useEffect(() => {
    if (active && mode !== "browse") setupRef.current?.focus();
    else setupRef.current?.blur();
  }, [active, mode]);

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (!active || !selectedItem) return;
    listRef.current?.scrollChildIntoView(`repos-row-${selected}`, { align: "nearest" });
  }, [active, selected, selectedItem]);

  useEffect(() => {
    selectedKeyRef.current = selectedKey;
    detailId.current += 1;
    setDetailMode("repo");
    setPrs([]);
    setPrError(null);
    setDiff("");
    setDiffOffset(0);
    setDetailError(null);
    setDetailLoading(false);
  }, [selectedKey]);

  useEffect(() => {
    if (detailMode !== "prs") return;
    prListRef.current?.scrollChildIntoView(`repos-pr-${prIndex}`, { align: "nearest" });
  }, [detailMode, prIndex]);

  const openUrl = useCallback(
    (url: string, label = "GitHub") => {
      if (!url) {
        onNotice(`No ${label} URL for this repository`);
        return;
      }
      if (!onOpenBrowser) {
        onNotice("The Browser tab is unavailable");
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

  const openSelected = useCallback(() => openUrl(selectedUrl, "GitHub"), [openUrl, selectedUrl]);

  const openFork = useCallback(() => {
    if (!selectedUrl) {
      onNotice("A GitHub origin is needed to open a fork page");
      return;
    }
    openUrl(forkUrl(selectedUrl), "fork");
  }, [onNotice, openUrl, selectedUrl]);

  const loadPrs = useCallback(async () => {
    if (!selectedOwnerRepo) {
      onNotice("A GitHub remote is needed to list pull requests");
      return;
    }
    const key = selectedKeyRef.current;
    const id = ++detailId.current;
    setDetailMode("prs");
    setPrLoading(true);
    setPrError(null);
    setPrs([]);
    setPrIndex(0);
    try {
      const result = await fetchPullRequests(selectedOwnerRepo);
      if (id !== detailId.current || selectedKeyRef.current !== key) return;
      setPrs(result);
    } catch (cause) {
      if (id !== detailId.current) return;
      setPrError(failure(cause));
    } finally {
      if (id === detailId.current) setPrLoading(false);
    }
  }, [onNotice, selectedOwnerRepo]);

  const loadDiff = useCallback(async () => {
    if (!selectedLocal) {
      onNotice("Diff is available for local checkouts");
      return;
    }
    const key = selectedKeyRef.current;
    const id = ++detailId.current;
    setDetailMode("diff");
    setDetailLoading(true);
    setDetailError(null);
    setDiff("");
    setDiffOffset(0);
    try {
      const result = await fetchLocalDiff(selectedLocal.path);
      if (id !== detailId.current || selectedKeyRef.current !== key) return;
      setDiff(result);
    } catch (cause) {
      if (id !== detailId.current) return;
      setDetailError(failure(cause));
    } finally {
      if (id === detailId.current) setDetailLoading(false);
    }
  }, [onNotice, selectedLocal]);

  const startSetup = useCallback((next: Exclude<Mode, "browse">) => {
    const value = next === "root" ? settings.localRoot : settings.remoteOwner;
    setDraft(value);
    setMode(next);
    setSearchFocus(false);
    searchRef.current?.blur();
  }, [settings.localRoot, settings.remoteOwner]);

  const saveSetup = useCallback(() => {
    if (mode === "browse") return;
    const next: RepoSettings =
      mode === "root"
        ? { ...settings, localRoot: draft.trim() }
        : { ...settings, remoteOwner: normalizeOwner(draft) };
    try {
      saveRepoSettings(next);
    } catch {
      onNotice("Could not save repository settings");
      return;
    }
    setSettings(next);
    setMode("browse");
    setDraft("");
    setupRef.current?.blur();
    lastRefresh.current = 0;
    void refresh(true, next);
    onNotice(mode === "root" ? "Local repository parent updated" : "GitHub owner updated");
  }, [draft, mode, onNotice, refresh, settings]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const stop = () => key.stopPropagation();

    if (mode !== "browse") {
      if (name === "escape") {
        stop();
        setMode("browse");
        setDraft("");
        setupRef.current?.blur();
      }
      return;
    }

    if (searchFocus) {
      if (name === "escape") {
        stop();
        setSearchFocus(false);
        setQuery("");
        searchRef.current?.blur();
      }
      return;
    }

    if (detailMode === "prs") {
      if (name === "escape") {
        stop();
        setDetailMode("repo");
        return;
      }
      if (name === "j" || name === "down") {
        stop();
        setPrIndex((index) => Math.max(0, Math.min(prs.length - 1, index + 1)));
        return;
      }
      if (name === "k" || name === "up") {
        stop();
        setPrIndex((index) => Math.max(0, index - 1));
        return;
      }
      if ((name === "return" || name === "enter" || name === "o") && prs[prIndex]) {
        stop();
        openUrl(prs[prIndex]!.url, "pull request");
      }
      return;
    }

    if (detailMode === "diff") {
      if (name === "escape") {
        stop();
        setDetailMode("repo");
        return;
      }
      if (name === "j" || name === "down") {
        stop();
        setDiffOffset((offset) => Math.min(Math.max(0, detailLines.length - visibleDiffLines), offset + 1));
        return;
      }
      if (name === "k" || name === "up") {
        stop();
        setDiffOffset((offset) => Math.max(0, offset - 1));
        return;
      }
      return;
    }

    if (name === "?") {
      stop();
      onHelp();
      return;
    }
    if (name === "/") {
      stop();
      setSearchFocus(true);
      return;
    }
    if (name === "s" && key.shift) {
      stop();
      startSetup("owner");
      return;
    }
    if (name === "s") {
      stop();
      startSetup("root");
      return;
    }
    if (name === "1") {
      stop();
      setScope("local");
      setSelected(0);
      return;
    }
    if (name === "2") {
      stop();
      setScope("remote");
      setSelected(0);
      return;
    }
    if (name === "3") {
      stop();
      setScope("all");
      setSelected(0);
      return;
    }
    if (name === "r") {
      stop();
      void refresh(true);
      return;
    }
    if (name === "j" || name === "down") {
      stop();
      setSelected((index) => Math.min(items.length - 1, index + 1));
      return;
    }
    if (name === "k" || name === "up") {
      stop();
      setSelected((index) => Math.max(0, index - 1));
      return;
    }
    if (name === "return" || name === "enter" || name === "o") {
      stop();
      openSelected();
      return;
    }
    if (name === "p") {
      stop();
      void loadPrs();
      return;
    }
    if (name === "d") {
      stop();
      void loadDiff();
      return;
    }
    if (name === "f") {
      stop();
      openFork();
      return;
    }
    if (name === "y") {
      stop();
      if (selectedLocal) void copy(selectedLocal.path, "path");
      else if (selectedRemote) void copy(selectedRemote.url, "URL");
      return;
    }
    if (name === "c") {
      stop();
      if (selectedUrl) void copy(cloneUrl(selectedUrl), "clone URL");
      else onNotice("No GitHub URL to clone");
      return;
    }
  });

  const localCount = filteredLocal.length;
  const remoteCount = filteredRemote.length;
  const errorText = [errors.local ? `local: ${errors.local}` : "", errors.remote ? `github: ${errors.remote}` : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>Repos</text>
        <box width={2} />
        <text fg={theme.dim}>{localRoot ? homePath(localRoot) : "no local parent"}</text>
        <text fg={theme.dim}> · {ownerLabel}</text>
        <box flexGrow={1} />
        <text fg={loading ? theme.accent : theme.dim}>{loading ? "refreshing…" : "? keys"}</text>
      </box>

      <box height={1} />

      {mode !== "browse" ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>{mode === "root" ? "Local parent " : "GitHub owner "}</text>
          <input
            ref={setupRef}
            flexGrow={1}
            value={draft}
            focused
            placeholder={mode === "root" ? "~/github" : "blank = authenticated account"}
            onInput={setDraft}
            onSubmit={saveSetup}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
          <text fg={theme.dim}> Enter save · Esc cancel</text>
        </box>
      ) : (
        <ScopeTabs
          scope={scope}
          localCount={localCount}
          remoteCount={remoteCount}
          onSelect={(next) => {
            setScope(next);
            setSelected(0);
          }}
        />
      )}

      {mode === "browse" ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>› </text>
          <input
            ref={searchRef}
            flexGrow={1}
            value={query}
            focused={searchFocus}
            placeholder={compact ? "filter repos" : "Filter local paths, names, languages"}
            onInput={setQuery}
            onSubmit={() => setSearchFocus(false)}
            backgroundColor={theme.bg}
            focusedTextColor={theme.fg}
            cursorColor={theme.accent}
          />
          <text fg={theme.dim}> /</text>
        </box>
      ) : (
        <box height={1} />
      )}

      <box height={1} />
      {errorText ? <text fg={theme.danger}>{clip(errorText, width - 6)}</text> : null}
      {detailError ? <text fg={theme.danger}>{clip(detailError, width - 6)}</text> : null}

      <box flexGrow={1} minHeight={1} flexDirection={wide ? "row" : "column"}>
        <box width={wide ? listWidth : "100%"} flexShrink={0} paddingRight={wide ? 2 : 0} flexDirection="column">
          <box flexGrow={1} minHeight={1}>
            {items.length === 0 ? (
              <EmptyRepos
                loading={loading}
                localRoot={localRoot}
                remoteError={errors.remote}
                query={query}
              />
            ) : (
              <scrollbox ref={listRef} flexGrow={1} scrollY>
                {scope === "all" ? (
                  <RepoGroup
                    label="Recent"
                    items={items}
                    offset={0}
                    selected={selected}
                    compact={compact}
                    onSelect={setSelected}
                  />
                ) : scope === "local" ? (
                  <RepoGroup
                    label="Local"
                    items={localItems}
                    offset={0}
                    selected={selected}
                    compact={compact}
                    onSelect={setSelected}
                  />
                ) : (
                  <RepoGroup
                    label="Remote"
                    items={remoteItems}
                    offset={0}
                    selected={selected}
                    compact={compact}
                    onSelect={setSelected}
                  />
                )}
              </scrollbox>
            )}
          </box>
        </box>

        {wide ? <box width={2} flexShrink={0} /> : null}

        <box flexGrow={1} minHeight={1} flexDirection="column" paddingTop={wide ? 0 : 1}>
          {detailMode === "prs" ? (
            <PrPanel
              repo={selectedOwnerRepo}
              prs={prs}
              index={prIndex}
              loading={prLoading}
              error={prError}
              width={detailWidth}
              listRef={prListRef}
              onSelect={setPrIndex}
            />
          ) : detailMode === "diff" ? (
            <DiffPanel
              repo={selectedLocal}
              loading={detailLoading}
              error={detailError}
              lines={detailLines}
              offset={diffOffset}
              visible={visibleDiffLines}
              width={detailWidth}
            />
          ) : selectedItem ? (
            <RepoDetail item={selectedItem} width={detailWidth} />
          ) : (
            <box flexDirection="column" width={detailWidth} flexShrink={0}>
              <text fg={theme.fgStrong}>No repository selected</text>
              <text fg={theme.muted}>
                Set a local parent with s, or choose a GitHub account with Shift+S.
              </text>
              <box height={1} />
              <text fg={theme.dim}>Recent local checkouts and remote repos appear together.</text>
            </box>
          )}
        </box>
      </box>

      <box height={1} flexShrink={0} />
      <text fg={theme.dim}>
        {mode !== "browse"
          ? "Enter save · Esc cancel"
          : detailMode === "prs"
            ? "j k select · Enter open in Mimir browser · Esc back"
            : detailMode === "diff"
              ? "j k scroll · Esc back"
              : compact
                ? "/ filter · 1/2/3 scope · j k · Enter · p · d · f · y · c · s/S · r"
                : "/ filter · 1 local 2 remote 3 all · j k select · Enter open · p PRs · d diff · f fork · y copy · c clone · s parent · Shift+S account · r refresh"}
      </text>
      <box height={1} />
    </box>
  );
}

function ScopeTabs({
  scope,
  localCount,
  remoteCount,
  onSelect,
}: {
  scope: Scope;
  localCount: number;
  remoteCount: number;
  onSelect: (scope: Scope) => void;
}) {
  const tabs: Array<{ id: Scope; label: string; count: number }> = [
    { id: "local", label: "Local", count: localCount },
    { id: "remote", label: "Remote", count: remoteCount },
    { id: "all", label: "All", count: localCount + remoteCount },
  ];
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      {tabs.map((tab, index) => {
        const active = tab.id === scope;
        return (
          <box key={tab.id} paddingRight={3} onMouseDown={() => onSelect(tab.id)}>
            <text fg={active ? theme.accent : theme.muted}>
              {active ? "▸ " : "  "}
              {index + 1} {tab.label} <span fg={theme.dim}>{tab.count}</span>
            </text>
          </box>
        );
      })}
      <box flexGrow={1} />
      <text fg={theme.dim}>recent first</text>
    </box>
  );
}

function RepoGroup({
  label,
  items,
  offset,
  selected,
  compact,
  onSelect,
}: {
  label: string;
  items: Item[];
  offset: number;
  selected: number;
  compact: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <>
      <text fg={theme.fgStrong}>
        {label.toUpperCase()} <span fg={theme.dim}>{items.length}</span>
      </text>
      {items.length === 0 ? (
        <text fg={theme.dim}>  none</text>
      ) : (
        items.map((item, index) => {
          const position = offset + index;
          return (
            <RepoRow
              key={`${item.kind}:${item.kind === "local" ? item.repo.path : item.repo.nameWithOwner}`}
              item={item}
              position={position}
              selected={position === selected}
              compact={compact}
              onSelect={() => onSelect(position)}
            />
          );
        })
      )}
    </>
  );
}

function RepoRow({
  item,
  position,
  selected,
  compact,
  onSelect,
}: {
  item: Item;
  position: number;
  selected: boolean;
  compact: boolean;
  onSelect: () => void;
}) {
  const local = item.kind === "local" ? item.repo : null;
  const remote = item.kind === "remote" ? item.repo : null;
  const meta = local
    ? `${local.branch}${local.dirty ? " ●" : ""}`
    : `${remote?.isPrivate ? "private" : "public"}${remote?.isFork ? " · fork" : ""}`;
  return (
    <box
      id={`repos-row-${position}`}
      flexDirection="row"
      height={1}
      width="100%"
      backgroundColor={selected ? theme.surface : undefined}
      onMouseDown={onSelect}
    >
      <text fg={selected ? theme.accent : theme.dim}>{selected ? "▸ " : "  "}</text>
      <text fg={item.kind === "local" ? theme.accent : theme.muted}>{item.kind === "local" ? "L " : "R "}</text>
      <text fg={selected ? theme.fgStrong : theme.fg}>{clip(local?.name ?? remote?.name ?? "", compact ? 15 : 20)}</text>
      <text fg={theme.dim}> {clip(meta, compact ? 9 : 14)}</text>
      <box flexGrow={1} />
      <text fg={theme.muted}>{relativeTime(local?.activity ?? remote?.activity ?? 0)}</text>
    </box>
  );
}

function RepoDetail({ item, width }: { item: Item; width: number }) {
  if (item.kind === "local") {
    const repo = item.repo;
    return (
      <box flexDirection="column" width={width} flexShrink={0}>
        <box flexDirection="row" height={1}>
          <text fg={theme.fgStrong}>{clip(repo.name, width - 10)}</text>
          <box flexGrow={1} />
          <text fg={theme.muted}>local</text>
        </box>
        <text fg={theme.muted}>{clip(homePath(repo.path, width - 2), width - 2)}</text>
        <box height={1} />
        <text fg={theme.fg}>
          {clip(repo.branch, width - 2)}
          {repo.dirty ? <span fg={theme.danger}> ● dirty</span> : <span fg={theme.dim}> clean</span>}
        </text>
        <text fg={theme.dim}>
          {repo.ahead > 0 ? `↑${repo.ahead} ` : ""}
          {repo.behind > 0 ? `↓${repo.behind}` : ""}
          {repo.ahead === 0 && repo.behind === 0 ? "in sync with its upstream" : ""}
        </text>
        <box height={1} />
        {repo.lastCommit ? (
          <>
            <text fg={theme.fg}>{clip(repo.lastCommit.subject, width - 2)}</text>
            <text fg={theme.dim}>
              {clip(repo.lastCommit.author, width - 16)} · {relativeTime(repo.lastCommit.at)} · {repo.lastCommit.hash}
            </text>
          </>
        ) : (
          <text fg={theme.dim}>No commits yet.</text>
        )}
        <box height={1} />
        {repo.originUrl ? (
          <text fg={theme.muted}>{clip(repo.originUrl, width - 2)}</text>
        ) : (
          <text fg={theme.dim}>No origin remote configured.</text>
        )}
        <box flexGrow={1} />
        <text fg={theme.dim}>
          {repo.remoteUrl ? "Enter open · p PRs · d diff · f fork" : "d diff · local checkout only"}
        </text>
        <text fg={theme.dim}>y copy path · r refresh</text>
      </box>
    );
  }

  const repo = item.repo;
  return (
    <box flexDirection="column" width={width} flexShrink={0}>
      <box flexDirection="row" height={1}>
        <text fg={theme.fgStrong}>{clip(repo.nameWithOwner, width - 10)}</text>
        <box flexGrow={1} />
        <text fg={repo.isPrivate ? theme.accent : theme.muted}>{repo.isPrivate ? "private" : "public"}</text>
      </box>
      <text fg={theme.muted}>{clip(repo.description || "No description.", width - 2)}</text>
      <box height={1} />
      <text fg={theme.fg}>
        {repo.isFork ? "fork" : "source"} · {repo.language || "unknown language"} · ★ {repo.stars}
      </text>
      <text fg={theme.dim}>pushed {relativeTime(repo.activity)}</text>
      <text fg={theme.muted}>{clip(repo.url, width - 2)}</text>
      <box height={1} />
      <text fg={theme.dim}>Enter open · p PRs · f fork</text>
      <text fg={theme.dim}>y copy URL · r refresh</text>
      <box flexGrow={1} />
    </box>
  );
}

function PrPanel({
  repo,
  prs,
  index,
  loading,
  error,
  width,
  listRef,
  onSelect,
}: {
  repo: string;
  prs: PullRequest[];
  index: number;
  loading: boolean;
  error: string | null;
  width: number;
  listRef: RefObject<ScrollBoxRenderable | null>;
  onSelect: (index: number) => void;
}) {
  return (
    <box flexDirection="column" width={width} flexShrink={0} flexGrow={1}>
      <text fg={theme.fgStrong}>Pull requests</text>
      <text fg={theme.muted}>{repo || "No GitHub remote"} · recent first</text>
      <box height={1} />
      {loading ? (
        <text fg={theme.muted}>Loading pull requests…</text>
      ) : error ? (
        <text fg={theme.danger}>{clip(error, width - 2)}</text>
      ) : prs.length === 0 ? (
        <text fg={theme.dim}>No pull requests returned.</text>
      ) : (
        <scrollbox ref={listRef} flexGrow={1} scrollY>
          {prs.map((pr, position) => {
            const selected = position === index;
            return (
              <box
                key={pr.number}
                id={`repos-pr-${position}`}
                flexDirection="row"
                height={1}
                backgroundColor={selected ? theme.surface : undefined}
                onMouseDown={() => onSelect(position)}
              >
                <text fg={selected ? theme.accent : theme.dim}>{selected ? "▸ " : "  "}</text>
                <text fg={theme.dim}>#{pr.number} </text>
                <text fg={selected ? theme.fgStrong : theme.fg}>{clip(pr.title, width - 18)}</text>
                <box flexGrow={1} />
                <text fg={pr.state === "OPEN" ? theme.accent : theme.dim}>
                  {pr.isDraft ? "draft" : pr.state.toLowerCase()}
                </text>
              </box>
            );
          })}
        </scrollbox>
      )}
      <text fg={theme.dim}>j k select · Enter open PR · Esc back</text>
    </box>
  );
}

function DiffPanel({
  repo,
  loading,
  error,
  lines,
  offset,
  visible,
  width,
}: {
  repo: LocalRepo | null;
  loading: boolean;
  error: string | null;
  lines: string[];
  offset: number;
  visible: number;
  width: number;
}) {
  return (
    <box flexDirection="column" width={width} flexShrink={0} flexGrow={1}>
      <text fg={theme.fgStrong}>Diff · {repo?.name ?? "local checkout"}</text>
      <text fg={theme.muted}>{repo?.branch ?? ""} · working tree</text>
      <box height={1} />
      {loading ? (
        <text fg={theme.muted}>Reading git diff…</text>
      ) : error ? (
        <text fg={theme.danger}>{clip(error, width - 2)}</text>
      ) : lines.length === 1 && lines[0] === "No staged or unstaged changes." ? (
        <text fg={theme.dim}>{lines[0]}</text>
      ) : (
        lines.slice(offset, offset + visible).map((line, index) => {
          const color = line.startsWith("+") && !line.startsWith("+++")
            ? theme.accent
            : line.startsWith("-") && !line.startsWith("---")
              ? theme.danger
              : line.startsWith("STATUS") || line.startsWith("UNSTAGED") || line.startsWith("STAGED") || line.startsWith("PATCH")
                ? theme.fgStrong
                : theme.muted;
          return (
            <text key={`${offset + index}-${line.slice(0, 20)}`} fg={color}>
              {clip(line, width - 2)}
            </text>
          );
        })
      )}
      <box flexGrow={1} />
      <text fg={theme.dim}>j k scroll · Esc back</text>
    </box>
  );
}

function EmptyRepos({
  loading,
  localRoot,
  remoteError,
  query,
}: {
  loading: boolean;
  localRoot: string;
  remoteError: string | null;
  query: string;
}) {
  if (loading) return <text fg={theme.muted}>Scanning local checkouts and GitHub…</text>;
  if (query) return <text fg={theme.dim}>No repositories match this filter.</text>;
  return (
    <box flexDirection="column">
      <text fg={theme.muted}>No repositories loaded.</text>
      <text fg={theme.dim}>{localRoot ? "The local parent has no git checkouts." : "Press s to set a local parent folder."}</text>
      {remoteError ? <text fg={theme.danger}>{clip(remoteError, 50)}</text> : null}
    </box>
  );
}
