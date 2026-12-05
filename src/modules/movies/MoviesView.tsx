import type { InputRenderable } from "@opentui/core";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { homedir } from "node:os";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import {
  MOVIE_COLLECTIONS,
  missingMovieTools,
  moviesDependencies,
  planFlixCommand,
  type MovieCollection,
  type MovieDependencyStatus,
  type MoviePick,
} from "../../services/movies/flix";

type Focus = "query" | "season" | "episodes" | null;

/**
 * Integration: flix-cli is the search/scrape tool, fzf is its picker and mpv is
 * the player. Mimir gives the tool a real terminal pane and stays out of the
 * playback path, so the normal flix-cli flow remains intact.
 */
export function MoviesView({ active, workspace, onNotice, onHelp, onOpenTerminal }: ModuleProps) {
  const { width, height } = useTerminalDimensions();
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState(false);
  const [season, setSeason] = useState("");
  const [episodes, setEpisodes] = useState("");
  const [focus, setFocus] = useState<Focus>(null);
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [pickIndex, setPickIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deps, setDeps] = useState<MovieDependencyStatus>(() => moviesDependencies());
  const queryRef = useRef<InputRenderable | null>(null);
  const seasonRef = useRef<InputRenderable | null>(null);
  const episodesRef = useRef<InputRenderable | null>(null);
  const focusRef = useRef<Focus>(null);

  const changeFocus = useCallback((next: Focus) => {
    focusRef.current = next;
    setFocus(next);
  }, []);

  const wide = width >= 96;
  const compact = !wide || height < 28;
  const veryCompact = height < 26;
  const collection = MOVIE_COLLECTIONS[collectionIndex] ?? MOVIE_COLLECTIONS[0]!;
  const currentPick = collection.picks[pickIndex] ?? collection.picks[0] ?? null;
  const missing = missingMovieTools(deps);

  const previewTarget = query.trim() || currentPick?.query || "";
  const previewSeries = query.trim().length > 0 ? series : (currentPick?.series ?? series);
  const preview = useMemo(() => {
    if (previewTarget.length === 0) return 'flix-cli "…"';
    const plan = planFlixCommand(previewTarget, previewSeries, season, episodes);
    return plan.ok ? plan.preview : `flix-cli "${previewTarget}"`;
  }, [episodes, previewSeries, previewTarget, season]);

  useEffect(() => {
    if (active) {
      setDeps(moviesDependencies());
      changeFocus("query");
      return;
    }
    changeFocus(null);
    queryRef.current?.blur();
    seasonRef.current?.blur();
    episodesRef.current?.blur();
  }, [active, changeFocus]);

  useEffect(() => {
    if (!active || focus === null) return;
    const input = focus === "query" ? queryRef.current : focus === "season" ? seasonRef.current : episodesRef.current;
    input?.focus();
  }, [active, focus, series]);

  const chooseCollection = useCallback((index: number) => {
    setCollectionIndex(index);
    setPickIndex(0);
    setError(null);
  }, []);

  const choosePick = useCallback(
    (index: number) => {
      const next = collection.picks[index];
      if (!next) return;
      setPickIndex(index);
      setQuery(next.query);
      setSeries(next.series);
      setSeason("");
      setEpisodes("");
      setError(null);
    },
    [collection],
  );

  const movePick = useCallback(
    (delta: number) => {
      if (collection.picks.length === 0) return;
      const next = Math.max(0, Math.min(collection.picks.length - 1, pickIndex + delta));
      choosePick(next);
    },
    [choosePick, collection.picks.length, pickIndex],
  );

  const toggleSeries = useCallback(() => {
    const next = !series;
    setSeries(next);
    if (next) changeFocus("season");
    else if (focusRef.current === "season" || focusRef.current === "episodes") changeFocus("query");
    setError(null);
  }, [changeFocus, series]);

  const launch = useCallback(
    (override?: MoviePick) => {
      const target = override?.query ?? (query.trim() || currentPick?.query || "");
      const targetSeries = override?.series ?? (query.trim().length > 0 ? series : (currentPick?.series ?? series));
      if (target.length === 0) {
        const message = "Type a title or choose one below.";
        setError(message);
        onNotice(message);
        return;
      }

      const freshDeps = moviesDependencies();
      setDeps(freshDeps);
      const missingTools = missingMovieTools(freshDeps);
      if (missingTools.length > 0) {
        const message = `Missing ${missingTools.join(", ")}. Install them to play.`;
        setError(message);
        onNotice(message);
        return;
      }

      const plan = planFlixCommand(target, targetSeries, override ? "" : season, override ? "" : episodes);
      if (!plan.ok) {
        setError(plan.error);
        onNotice(plan.error);
        return;
      }

      const pane = workspace.openCommand("flix-cli", plan.args, {
        cwd: homedir(),
        title: `Movies · ${target}`.slice(0, 60),
        splitAxis: "row",
      });
      if (!pane) {
        const message = "Could not open a terminal for flix-cli.";
        setError(message);
        onNotice(message);
        return;
      }

      setError(null);
      changeFocus(null);
      queryRef.current?.blur();
      onOpenTerminal();
      onNotice(`Starting flix-cli for ${target}`);
    },
    [changeFocus, currentPick, episodes, onNotice, onOpenTerminal, query, season, series, workspace],
  );

  const cycleFocus = useCallback(
    (delta: number) => {
      const order: Focus[] = series ? ["query", "season", "episodes"] : ["query"];
      const current = focusRef.current;
      const index = current === null ? -1 : order.indexOf(current);
      const next = index + delta;
      changeFocus(next < 0 || next >= order.length ? null : order[next]!);
    },
    [changeFocus, series],
  );

  useKeyboard((key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const stop = () => key.stopPropagation();

    if (focusRef.current !== null) {
      if (name === "escape") {
        stop();
        changeFocus(null);
        return;
      }
      if (name === "tab") {
        stop();
        cycleFocus(key.shift ? -1 : 1);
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
      changeFocus("query");
      return;
    }
    if (name === "s") {
      stop();
      toggleSeries();
      return;
    }
    if (name === "tab") {
      stop();
      chooseCollection((collectionIndex + 1) % MOVIE_COLLECTIONS.length);
      return;
    }
    if (name === "j" || name === "down") {
      stop();
      movePick(1);
      return;
    }
    if (name === "k" || name === "up") {
      stop();
      movePick(-1);
      return;
    }
    if (name === "return" || name === "enter") {
      stop();
      launch();
    }
  });

  const shelfWidth = wide ? Math.max(42, Math.floor(width * 0.54)) : width - 4;
  const sideWidth = wide ? Math.max(34, width - shelfWidth - 8) : width - 4;

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>MOVIES & TV</text>
        <box flexGrow={1} />
        <text fg={missing.length > 0 ? theme.danger : theme.accent}>●</text>
        <text fg={theme.muted}> {missing.length > 0 ? `${missing.length} missing` : "ready"}</text>
      </box>
      <text fg={theme.fgStrong}>What are we watching?</text>
      {veryCompact ? null : (
        <text fg={theme.muted}>Any title, any era. Search here; flix-cli finds it and mpv screens it.</text>
      )}

      <box height={1} flexShrink={0} />

      <box
        border
        borderStyle="single"
        borderColor={focus === "query" ? theme.borderActive : theme.border}
        backgroundColor={theme.surface}
        height={3}
        paddingLeft={1}
        paddingRight={1}
        flexShrink={0}
      >
        <box flexDirection="row" height={1} alignItems="center">
          <text fg={theme.accent}>› </text>
          <input
            ref={queryRef}
            flexGrow={1}
            value={query}
            focused={focus === "query"}
            placeholder="Search a movie, series, anything…"
            onMouseDown={() => changeFocus("query")}
            onInput={(value) => {
              setQuery(value);
              setError(null);
            }}
            onSubmit={() => launch()}
            backgroundColor={theme.surface}
            focusedTextColor={theme.fgStrong}
            cursorColor={theme.accent}
          />
          <text fg={theme.dim}> enter</text>
        </box>
      </box>

      {error ? <text fg={theme.danger}>{clip(error, width - 4)}</text> : null}

      <box flexDirection="row" height={1} flexShrink={0}>
        <box flexDirection="row" onMouseDown={toggleSeries}>
          <text fg={series ? theme.accent : theme.muted}>{series ? "▣ " : "▢ "}</text>
          <text fg={series ? theme.fgStrong : theme.muted}>TV episode options</text>
        </box>
        <box flexGrow={1} />
        <text fg={theme.dim}>{series ? "optional — flix-cli asks when blank" : "s toggles"}</text>
      </box>

      {series ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.muted}>Season </text>
          <input
            ref={seasonRef}
            width={5}
            value={season}
            focused={focus === "season"}
            placeholder="—"
            onMouseDown={() => changeFocus("season")}
            onInput={(value) => {
              setSeason(value.replace(/\D/g, ""));
              setError(null);
            }}
            onSubmit={() => launch()}
            backgroundColor={theme.surface}
            focusedTextColor={theme.fgStrong}
            cursorColor={theme.accent}
          />
          <box width={2} />
          <text fg={theme.muted}>Episodes </text>
          <input
            ref={episodesRef}
            width={8}
            value={episodes}
            focused={focus === "episodes"}
            placeholder="1 or 1-3"
            onMouseDown={() => changeFocus("episodes")}
            onInput={(value) => {
              setEpisodes(value.replace(/[^\d-]/g, ""));
              setError(null);
            }}
            onSubmit={() => launch()}
            backgroundColor={theme.surface}
            focusedTextColor={theme.fgStrong}
            cursorColor={theme.accent}
          />
        </box>
      ) : null}

      <box height={1} flexShrink={0} />

      <box flexGrow={1} minHeight={1} flexDirection={wide ? "row" : "column"}>
        <box flexDirection="column" width={wide ? shelfWidth : "100%"} paddingRight={wide ? 2 : 0}>
          <Shelf
            collection={collection}
            collectionIndex={collectionIndex}
            pickIndex={pickIndex}
            width={shelfWidth}
            compact={compact}
            onCollection={chooseCollection}
            onPick={(index) => {
              choosePick(index);
              launch(collection.picks[index]);
            }}
          />
        </box>

        <box flexDirection="column" flexGrow={1} minWidth={1}>
          {compact ? (
            <box flexDirection="row" height={1}>
              <DependencyBadge label="flix-cli" ok={deps.flixCli} />
              <box width={2} />
              <DependencyBadge label="mpv" ok={deps.mpv} />
              <box width={2} />
              <DependencyBadge label="fzf" ok={deps.fzf} />
            </box>
          ) : (
            <>
              <box flexDirection="row" height={1}>
                <text fg={theme.fgStrong}>Session</text>
                <box flexGrow={1} />
                <text fg={theme.dim}>flix-cli → fzf → mpv</text>
              </box>
              <box flexDirection="row" height={1}>
                <text fg={theme.muted}>Tools</text>
                <box width={2} />
                <DependencyBadge label="flix-cli" ok={deps.flixCli} />
                <box width={2} />
                <DependencyBadge label="mpv" ok={deps.mpv} />
                <box width={2} />
                <DependencyBadge label="fzf" ok={deps.fzf} />
              </box>
            </>
          )}
          {missing.length > 0 ? (
            <>
              <text fg={theme.danger}>{clip(`Missing ${missing.join(", ")}`, sideWidth)}</text>
              <text fg={theme.dim}>pipx install flix-cli · add mpv + fzf</text>
            </>
          ) : (
            <text fg={theme.muted}>Ready. fzf picks the result; mpv plays it.</text>
          )}

          {compact ? null : <box height={1} />}
          {compact ? null : <text fg={theme.dim}>1  flix-cli searches FLIXHQ</text>}
          {compact ? null : <text fg={theme.dim}>2  fzf picks a title or episode</text>}
          {compact ? null : <text fg={theme.dim}>3  mpv opens the stream</text>}
          {compact ? null : <box height={1} />}
          <text fg={theme.dim}>Command</text>
          <text fg={theme.fg}>{clip(preview, sideWidth)}</text>
          {compact ? null : <text fg={theme.dim}>Playback opens in its own mpv window.</text>}
        </box>
      </box>

      <box height={1} flexShrink={0} />
      <text fg={theme.dim}>
        {focus === "query"
          ? "type to search · Tab for picks · Enter play · Esc leave"
          : "j k choose · Tab shelf · / search · s series · Enter play · ? keys"}
      </text>
      <box height={1} />
    </box>
  );
}

function Shelf({
  collection,
  collectionIndex,
  pickIndex,
  width,
  compact,
  onCollection,
  onPick,
}: {
  collection: MovieCollection;
  collectionIndex: number;
  pickIndex: number;
  width: number;
  compact: boolean;
  onCollection: (index: number) => void;
  onPick: (index: number) => void;
}) {
  return (
    <>
      <text fg={theme.fgStrong}>Try a search</text>
      <box flexDirection="row" height={1}>
        {MOVIE_COLLECTIONS.map((item, index) => (
          <box key={item.id} paddingRight={2} onMouseDown={() => onCollection(index)}>
            <text fg={index === collectionIndex ? theme.accent : theme.muted}>
              {index === collectionIndex ? "▸ " : "  "}
              {item.label}
            </text>
          </box>
        ))}
      </box>
      {collection.picks.map((pick, index) => {
        const selected = index === pickIndex;
        return (
          <box
            key={pick.title}
            flexDirection="row"
            height={1}
            backgroundColor={selected ? theme.surface : undefined}
            onMouseDown={() => onPick(index)}
          >
            <text fg={selected ? theme.accent : theme.dim}>{selected ? "▌ " : "  "}</text>
            <text fg={selected ? theme.fgStrong : theme.fg}>{clip(pick.title, Math.max(18, width - 12))}</text>
            <text fg={theme.dim}>
              {"  "}
              {pick.year} · {pick.kind}
            </text>
          </box>
        );
      })}
      {compact ? null : <text fg={theme.dim}>Starting points — search anything else.</text>}
    </>
  );
}

function DependencyBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <text>
      <span fg={ok ? theme.accent : theme.danger}>●</span>
      <span fg={theme.muted}> {label}</span>
    </text>
  );
}

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}
