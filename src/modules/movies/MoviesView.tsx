import type { InputRenderable } from "@opentui/core";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { homedir } from "node:os";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { TerminalPane } from "../terminal/TerminalPane";
import { TerminalSession } from "../terminal/TerminalSession";
import {
  MOVIE_COLLECTIONS,
  missingMovieTools,
  moviesDependencies,
  planLuffyCommand,
  type MovieCollection,
  type MovieDependencyStatus,
  type MoviePick,
} from "../../services/movies/luffy";

type Focus = "query" | "season" | "episodes" | null;

interface MoviePlayer {
  session: TerminalSession;
  title: string;
}

/**
 * Integration: luffy is the search/scrape tool, fzf is its picker and mpv is
 * the player. The picker runs in this section's own terminal, not in the
 * Terminal, so a movie search never moves the user out of Movies or reuses a
 * shell pane. mpv still owns playback in its own window.
 */
export function MoviesView({ active, config, onNotice, onHelp }: ModuleProps) {
  const { width, height } = useModuleSize(active);
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState(false);
  const [season, setSeason] = useState("");
  const [episodes, setEpisodes] = useState("");
  const [focus, setFocus] = useState<Focus>(null);
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [pickIndex, setPickIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [deps, setDeps] = useState<MovieDependencyStatus>(() => moviesDependencies());
  const [player, setPlayer] = useState<MoviePlayer | null>(null);
  const [playerOutput, setPlayerOutput] = useState(false);
  const playerRef = useRef<MoviePlayer | null>(null);
  const queryRef = useRef<InputRenderable | null>(null);
  const seasonRef = useRef<InputRenderable | null>(null);
  const episodesRef = useRef<InputRenderable | null>(null);
  const focusRef = useRef<Focus>(null);

  const changeFocus = useCallback((next: Focus) => {
    focusRef.current = next;
    setFocus(next);
  }, []);

  const wide = width >= 80;
  const compact = !wide || height < 28;
  const veryCompact = height < 26;
  const collection = MOVIE_COLLECTIONS[collectionIndex] ?? MOVIE_COLLECTIONS[0]!;
  const currentPick = collection.picks[pickIndex] ?? collection.picks[0] ?? null;
  const missing = missingMovieTools(deps);

  const previewTarget = query.trim() || currentPick?.query || "";
  const previewSeries = query.trim().length > 0 ? series : (currentPick?.series ?? series);
  const preview = useMemo(() => {
    if (previewTarget.length === 0) return 'luffy "…"';
    const plan = planLuffyCommand(previewTarget, previewSeries, season, episodes);
    return plan.ok ? plan.preview : `luffy "${previewTarget}"`;
  }, [episodes, previewSeries, previewTarget, season]);

  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  useEffect(() => {
    if (active && !player) {
      setDeps(moviesDependencies());
      changeFocus("query");
      return;
    }
    changeFocus(null);
    queryRef.current?.blur();
    seasonRef.current?.blur();
    episodesRef.current?.blur();
  }, [active, changeFocus, player]);

  // luffy owns a real PTY. Disposing it on unmount is what keeps a hidden
  // movie search from outliving the section.
  useEffect(
    () => () => {
      playerRef.current?.session.dispose();
      playerRef.current = null;
    },
    [],
  );

  // The picker can spend a moment scraping before its first byte. Holding the
  // terminal until then keeps the screen from looking like a dead black pane.
  useEffect(() => {
    if (!player) {
      setPlayerOutput(false);
      return;
    }
    setPlayerOutput(player.session.hasOutput);
    return player.session.onActivity(() => setPlayerOutput(true));
  }, [player]);

  useEffect(() => {
    if (!player) return;
    const stop = player.session.onExit(() => {
      // A manual close already cleared the player; do not report it twice.
      if (playerRef.current?.session !== player.session) return;
      playerRef.current = null;
      player.session.dispose();
      setPlayer(null);
      onNotice("luffy closed · back to Movies");
    });
    return stop;
  }, [onNotice, player]);

  const stopPlayer = useCallback(() => {
    const current = playerRef.current;
    if (!current) return;
    playerRef.current = null;
    current.session.dispose();
    setPlayer(null);
    onNotice("luffy closed · back to Movies");
  }, [onNotice]);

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

      const plan = planLuffyCommand(target, targetSeries, override ? "" : season, override ? "" : episodes);
      if (!plan.ok) {
        setError(plan.error);
        onNotice(plan.error);
        return;
      }

      const luffy = Bun.which("luffy") ?? "luffy";
      const session = new TerminalSession({
        id: `movies-${Date.now().toString(36)}`,
        shell: luffy,
        args: plan.args,
        cwd: homedir(),
        cols: Math.max(40, width - 8),
        rows: Math.max(12, height - 8),
      });
      const next: MoviePlayer = { session, title: target };
      playerRef.current = next;
      setPlayerOutput(false);
      setPlayer(next);
      setError(null);
      changeFocus(null);
      queryRef.current?.blur();
      onNotice(`Searching for ${target} inside Movies`);
    },
    [changeFocus, currentPick, episodes, height, onNotice, query, season, series, width],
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

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const stop = () => key.stopPropagation();

    if (playerRef.current) {
      // The picker owns the keyboard. Ctrl+Alt+X is the escape hatch when fzf
      // is waiting on something and Esc only backs out of its menu.
      if (key.ctrl && key.meta && name === "x") {
        stop();
        stopPlayer();
      }
      return;
    }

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

  if (player) {
    return (
      <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>MIMIR CINEMA</text>
          <text fg={theme.dim}> · luffy</text>
          <box flexGrow={1} />
          <text fg={theme.muted}>{clip(player.title, Math.max(12, width - 42))}</text>
          <box width={2} />
          <box onMouseDown={stopPlayer}>
            <text fg={theme.dim}>× close</text>
          </box>
        </box>
        <text fg={theme.muted} flexShrink={0}>
          search and pick inside Movies · mpv opens its own window · Esc backs out of fzf
        </text>
        <box height={1} flexShrink={0} />
        <box
          flexGrow={1}
          minHeight={1}
          border
          borderStyle="single"
          borderColor={theme.borderActive}
          backgroundColor={theme.bg}
          paddingLeft={1}
          paddingRight={1}
        >
          {playerOutput ? (
            <TerminalPane
              session={player.session}
              active={active}
              scrollbackBytes={config.terminal.scrollbackBytes}
              newSession={config.keyboard.newSession}
              onResize={() => {}}
              onReady={() => () => {}}
            />
          ) : (
            <box flexGrow={1} flexDirection="column" justifyContent="center" alignItems="center">
              <text fg={theme.accent}>starting luffy…</text>
              <text fg={theme.muted}>{clip(`searching for ${player.title}`, width - 10)}</text>
            </box>
          )}
        </box>
        <text fg={theme.dim} flexShrink={0}>
          Ctrl+Alt+X closes the picker · closing it returns to Movies
        </text>
      </box>
    );
  }

  const shelfWidth = wide ? Math.max(38, Math.floor(width * 0.5)) : width - 4;
  const sideWidth = wide ? Math.max(30, width - shelfWidth - 8) : width - 4;
  const targetTitle = query.trim() || currentPick?.title || "Your search";
  const targetYear = query.trim() ? null : currentPick?.year;
  const targetKind = query.trim() ? (series ? "Series" : "Film") : currentPick?.kind;

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>MIMIR CINEMA</text>
        <text fg={theme.dim}> · stream night</text>
        <box flexGrow={1} />
        <text fg={missing.length > 0 ? theme.danger : theme.accent}>●</text>
        <text fg={theme.muted}> {missing.length > 0 ? `${missing.length} missing` : "ready"}</text>
      </box>
      <box height={1} />
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.fgStrong}>What are we watching?</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{targetKind === "Series" ? "series night" : "feature presentation"}</text>
      </box>
      {veryCompact ? null : (
        <text fg={theme.muted}>One search. luffy finds the stream; mpv opens the screen.</text>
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
          <text fg={theme.accent}>⌕ </text>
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
          <text fg={theme.dim}>{query.trim() ? "Enter play" : "search"}</text>
        </box>
      </box>

      {error ? <text fg={theme.danger}>{clip(error, width - 4)}</text> : null}
      <box flexDirection="row" height={1} flexShrink={0}>
        <box flexDirection="row" onMouseDown={toggleSeries}>
          <text fg={series ? theme.accent : theme.muted}>{series ? "▣ " : "▢ "}</text>
          <text fg={series ? theme.fgStrong : theme.muted}>TV episode options</text>
        </box>
        <box flexGrow={1} />
        <text fg={theme.dim}>{series ? "season / episodes optional" : "s toggles"}</text>
      </box>

      {series ? (
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.muted}>Season </text>
          <input
            ref={seasonRef}
            width={5}
            value={season}
            focused={focus === "season"}
            placeholder="-"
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
            onPick={choosePick}
          />
        </box>
        <box flexDirection="column" flexGrow={1} minWidth={1}>
          <FeaturePanel
            title={targetTitle}
            year={targetYear}
            kind={targetKind}
            series={series}
            query={query}
            preview={preview}
            width={sideWidth}
            compact={compact}
            deps={deps}
            missing={missing}
            onPlay={() => launch()}
          />
        </box>
      </box>

      <box height={1} flexShrink={0} />
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.dim}>
          {focus === "query" ? "type to search · Enter play · Esc leave" : "j k choose · Tab shelf · / search · s series · Enter play"}
        </text>
        <box flexGrow={1} />
        <text fg={theme.dim}>?</text>
      </box>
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
      <text fg={theme.fgStrong}>BROWSE</text>
      <text fg={theme.dim}>Starting points, or search anything.</text>
      <box height={1} />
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
      {compact ? null : <text fg={theme.dim}>Enter plays the selected search.</text>}
    </>
  );
}

function FeaturePanel({
  title,
  year,
  kind,
  series,
  query,
  preview,
  width,
  compact,
  deps,
  missing,
  onPlay,
}: {
  title: string;
  year: number | null | undefined;
  kind: string | undefined;
  series: boolean;
  query: string;
  preview: string;
  width: number;
  compact: boolean;
  deps: MovieDependencyStatus;
  missing: string[];
  onPlay: () => void;
}) {
  const label = query.trim() ? "YOUR SEARCH" : "NOW SHOWING";
  return (
    <box
      border
      borderStyle="single"
      borderColor={theme.border}
      backgroundColor={theme.surfaceSoft}
      flexDirection="column"
      flexGrow={1}
      minHeight={1}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row" height={1}>
        <text fg={theme.accent}>{label}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{series ? "series" : "film"}</text>
      </box>
      <text fg={theme.fgStrong}>{clip(title.toUpperCase(), width - 2)}</text>
      <text fg={theme.muted}>
        {year ?? "-"} · {kind ?? "Film"}
        {series ? " · episode options" : ""}
      </text>
      <box height={1} />
      {compact ? null : (
        <>
          <box
            backgroundColor={theme.accentSoft}
            border
            borderStyle="single"
            borderColor={theme.borderActive}
            height={5}
            flexDirection="column"
            justifyContent="center"
            paddingLeft={1}
            paddingRight={1}
            flexShrink={0}
          >
            <text fg={theme.accent}>▶ FEATURE</text>
            <text fg={theme.fgStrong}>{clip(title, width - 4)}</text>
            <text fg={theme.dim}>luffy → fzf → mpv</text>
          </box>
          <box height={1} />
        </>
      )}
      <box flexDirection="row" height={1} flexShrink={0} onMouseDown={onPlay}>
        <box backgroundColor={missing.length > 0 ? theme.surface : theme.accent} paddingLeft={1} paddingRight={1}>
          <text fg={missing.length > 0 ? theme.muted : theme.bg}>
            {missing.length > 0 ? "TOOLS MISSING" : "▶  PLAY"}
          </text>
        </box>
        <box width={2} />
        <text fg={theme.dim}>Enter</text>
      </box>
      <box height={1} />
      <box flexDirection="row" height={1}>
        <DependencyBadge label="luffy" ok={deps.luffy} />
        <box width={2} />
        <DependencyBadge label="mpv" ok={deps.mpv} />
        <box width={2} />
        <DependencyBadge label="fzf" ok={deps.fzf} />
      </box>
      {missing.length > 0 ? (
        <>
          <text fg={theme.danger}>{clip(`Missing ${missing.join(", ")}`, width - 2)}</text>
          <text fg={theme.dim}>github.com/DemonKingSwarn/luffy/releases</text>
          <text fg={theme.dim}>sudo apt install mpv fzf</text>
        </>
      ) : (
        <text fg={theme.muted}>Ready. fzf picks the result; mpv plays it.</text>
      )}
      <box flexGrow={1} />
      {compact ? null : (
        <>
          <text fg={theme.dim}>Command</text>
          <text fg={theme.fg}>{clip(preview, width - 2)}</text>
          <text fg={theme.dim}>Playback opens in its own mpv window.</text>
        </>
      )}
    </box>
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
