import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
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
  type MovieDependencyStatus,
  type MoviePick,
} from "../../services/movies/luffy";
import {
  loadMovieArtwork,
  movieArtworkFromCache,
  type MovieArtwork,
} from "../../services/movies/artwork";
import { moveSelection, pickMeta, posterGrid, posterInitials, truncate } from "./movies-ui";

type Focus = "query" | "season" | "episodes" | null;

interface MoviePlayer {
  session: TerminalSession;
  title: string;
}

type PlayerStatus = "starting" | "interactive" | "slow";

interface CinemaSelection {
  title: string;
  year: number | null;
  kind: "Film" | "Series";
  query: string;
  series: boolean;
}

const SCROLLBAR_OPTIONS = {
  showArrows: false,
  trackOptions: { foregroundColor: theme.borderActive, backgroundColor: theme.bg },
};

function artKey(pick: { query: string; kind: "Film" | "Series" }): string {
  return `${pick.kind}:${pick.query.trim().toLowerCase()}`;
}

function terminalTail(chunks: readonly Uint8Array[]): string {
  const byteLength = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  if (byteLength === 0) return "";
  const joined = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, " ")
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, " ")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-420);
}

/**
 * Integration: luffy is the search/scrape tool, fzf is its picker and mpv is
 * the player. The picker runs in this section's own terminal, not in the
 * Terminal, so a movie search never moves the user out of Movies or reuses a
 * shell pane. mpv still owns playback in its own window.
 *
 * The layout presents the same flow as a cinema shelf: the poster grid is
 * discovery, the detail panel is the selected title, and both read from the
 * existing collections. Poster art and synopses come from Wikipedia summaries,
 * cached outside the repository, and never replace the luffy search.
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
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>("starting");
  const [artwork, setArtwork] = useState<Record<string, MovieArtwork>>(() => {
    const seed: Record<string, MovieArtwork> = {};
    for (const entry of MOVIE_COLLECTIONS) {
      for (const pick of entry.picks) {
        const cached = movieArtworkFromCache({ title: pick.query, kind: pick.kind });
        if (cached) seed[artKey(pick)] = cached;
      }
    }
    return seed;
  });
  const playerRef = useRef<MoviePlayer | null>(null);
  const playerOutputRef = useRef<Uint8Array[]>([]);
  const playerOutputSize = useRef(0);
  const playerSlowRef = useRef(false);
  const queryRef = useRef<InputRenderable | null>(null);
  const seasonRef = useRef<InputRenderable | null>(null);
  const episodesRef = useRef<InputRenderable | null>(null);
  const focusRef = useRef<Focus>(null);
  const gridRef = useRef<ScrollBoxRenderable | null>(null);
  const requestedArt = useRef(new Set<string>());

  const changeFocus = useCallback((next: Focus) => {
    focusRef.current = next;
    setFocus(next);
  }, []);

  const wide = width >= 104;
  const short = height < 26;
  const compact = !wide || height < 36;
  const collection = MOVIE_COLLECTIONS[collectionIndex] ?? MOVIE_COLLECTIONS[0]!;
  const picks = collection.picks;
  const currentPick = picks[pickIndex] ?? picks[0] ?? null;
  const missing = missingMovieTools(deps);
  const ready = missing.length === 0;

  const detailWidth = wide ? Math.min(48, Math.max(36, Math.floor(width * 0.34))) : 0;
  const contentWidth = Math.max(20, width - 4);
  // The grid scrolls, so one column belongs to its scrollbar.
  const gridWidth = Math.max(20, (wide ? contentWidth - detailWidth - 3 : contentWidth) - 1);
  // Rows taken by the header, search, options, tabs, footer and, when the
  // detail panel is stacked, the summary block.
  const chromeRows = (short ? 9 : 10) + 3 + (wide ? 0 : 6);
  const metrics = posterGrid(gridWidth, Math.max(6, height - chromeRows - 1));

  const typed = query.trim();
  const selection: CinemaSelection | null = typed
    ? { title: typed, year: null, kind: series ? "Series" : "Film", query: typed, series }
    : currentPick
      ? { ...currentPick, series: currentPick.series || series }
      : null;

  const selectionArt: MovieArtwork | null = currentPick && !typed
    ? (artwork[artKey(currentPick)] ?? null)
    : typed
      ? (artwork[artKey({ query: typed, kind: series ? "Series" : "Film" })] ?? null)
      : null;

  const previewTarget = typed || currentPick?.query || "";
  const previewSeries = typed.length > 0 ? series : (currentPick?.series ?? series);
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
      // The shelf owns the keyboard; `/` moves into the search field.
      changeFocus(null);
      queryRef.current?.blur();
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
    if (player.session.hasOutput) setPlayerStatus("interactive");
    const timeout = setTimeout(() => {
      if (playerRef.current?.session !== player.session || player.session.hasOutput) return;
      playerSlowRef.current = true;
      setPlayerStatus("slow");
    }, 15_000);
    const stopActivity = player.session.onActivity(() => {
      setPlayerOutput(true);
      setPlayerStatus("interactive");
    });
    return () => {
      clearTimeout(timeout);
      stopActivity();
    };
  }, [player]);

  useEffect(() => {
    if (!player) return;
    let handled = false;
    const reportExit = (code: number | null) => {
      if (handled) return;
      handled = true;
      // A manual close already cleared the player; do not report it twice.
      if (playerRef.current?.session !== player.session) return;
      playerRef.current = null;
      player.session.dispose();
      setPlayer(null);
      setPlayerStatus("starting");
      const output = terminalTail(playerOutputRef.current);
      playerOutputRef.current = [];
      playerOutputSize.current = 0;
      const result = code === 0
        ? "luffy exited without opening playback."
        : `luffy exited with status ${code ?? "unknown"}.`;
      const guidance = output
        ? `${result} ${output}`
        : `${result} Update luffy, then run the same search with luffy --debug in Terminal.`;
      setError(guidance);
      onNotice(code === 0 ? "luffy finished without starting playback" : `luffy failed (${code ?? "unknown exit"})`);
    };
    const stop = player.session.onExit(reportExit);
    if (player.session.isExited) reportExit(player.session.status);
    return stop;
  }, [onNotice, player]);

  // Artwork is optional decoration: load it only while the section is visible
  // and never hold up the grid waiting for the network.
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const pending = MOVIE_COLLECTIONS[collectionIndex]?.picks.filter(
      (pick) => !requestedArt.current.has(artKey(pick)),
    ) ?? [];
    for (const pick of pending) requestedArt.current.add(artKey(pick));
    if (pending.length === 0) return () => controller.abort();

    void (async () => {
      for (const pick of pending) {
        const resolved = await loadMovieArtwork(
          { title: pick.query, kind: pick.kind },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setArtwork((previous) => ({ ...previous, [artKey(pick)]: resolved }));
      }
    })();

    return () => {
      controller.abort();
      for (const pick of pending) requestedArt.current.delete(artKey(pick));
    };
  }, [active, collectionIndex]);

  useEffect(() => {
    if (!active || player) return;
    gridRef.current?.scrollChildIntoView(`cinema-card-${pickIndex}`, { align: "nearest", inset: 1 });
  }, [active, collectionIndex, pickIndex, player]);

  const stopPlayer = useCallback(() => {
    const current = playerRef.current;
    if (!current) return;
    playerRef.current = null;
    current.session.dispose();
    setPlayer(null);
    setPlayerStatus("starting");
    playerOutputRef.current = [];
    playerOutputSize.current = 0;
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

  const choosePick = useCallback((index: number) => {
    setPickIndex(index);
    setError(null);
  }, []);

  const movePick = useCallback(
    (direction: "up" | "down" | "left" | "right") => {
      setPickIndex((current) => moveSelection(current, direction, picks.length, metrics.columns));
    },
    [metrics.columns, picks.length],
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
      const target = override?.query ?? (typed || currentPick?.query || "");
      const targetSeries = override?.series ?? (typed.length > 0 ? series : (currentPick?.series ?? series));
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
      playerOutputRef.current = [];
      playerOutputSize.current = 0;
      playerSlowRef.current = false;
      session.onActivity((data) => {
        const maximum = 16 * 1024;
        const chunk = data.byteLength > maximum ? data.slice(data.byteLength - maximum) : data.slice();
        playerOutputRef.current.push(chunk);
        playerOutputSize.current += chunk.byteLength;
        while (playerOutputSize.current > maximum && playerOutputRef.current.length > 1) {
          const removed = playerOutputRef.current.shift();
          playerOutputSize.current -= removed?.byteLength ?? 0;
        }
      });
      const next: MoviePlayer = { session, title: target };
      playerRef.current = next;
      setPlayerOutput(false);
      setPlayerStatus("starting");
      setPlayer(next);
      setError(null);
      changeFocus(null);
      queryRef.current?.blur();
      onNotice(`Searching for ${target} inside Movies`);
    },
    [changeFocus, currentPick, episodes, height, onNotice, season, series, typed, width],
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
      movePick("down");
      return;
    }
    if (name === "k" || name === "up") {
      stop();
      movePick("up");
      return;
    }
    if (name === "h" || name === "left") {
      stop();
      movePick("left");
      return;
    }
    if (name === "l" || name === "right") {
      stop();
      movePick("right");
      return;
    }
    if (name === "return" || name === "enter") {
      stop();
      launch();
    }
  });

  if (player) {
    const playerLabel = playerStatus === "starting"
      ? "searching"
      : playerStatus === "interactive"
        ? "picker active"
        : "still waiting";
    return (
      <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
        <box flexDirection="row" height={1} flexShrink={0}>
          <text fg={theme.accent}>◍</text>
          <text fg={theme.fgStrong}> MIMIR CINEMA</text>
          <text fg={theme.dim}> · {playerLabel}</text>
          <box flexGrow={1} />
          <text fg={theme.muted}>{truncate(player.title, Math.max(12, width - 46))}</text>
          <box width={2} />
          <box onMouseDown={stopPlayer}>
            <text fg={theme.dim}>× close</text>
          </box>
        </box>
        <text fg={theme.dim} flexShrink={0}>
          {truncate("luffy searches · fzf selects · mpv plays in its own window", contentWidth)}
        </text>
        <box height={1} flexShrink={0} />
        <box
          flexGrow={1}
          minHeight={1}
          border
          borderStyle="rounded"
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
              <text fg={playerStatus === "slow" ? theme.danger : theme.accent}>
                {playerStatus === "slow" ? "luffy has not shown results yet" : "starting luffy..."}
              </text>
              <text fg={theme.muted}>
                {truncate(
                  playerStatus === "slow"
                    ? "The provider may be slow or unreachable. Wait, or close the picker and try luffy --debug in Terminal."
                    : `searching for ${player.title}`,
                  contentWidth,
                )}
              </text>
            </box>
          )}
        </box>
        <text fg={theme.dim} flexShrink={0}>
          {truncate("Ctrl+Alt+X closes the picker · Esc backs out of fzf · closing returns to Movies", contentWidth)}
        </text>
        <box height={1} />
      </box>
    );
  }

  const statusText = !ready ? `${missing.length} missing` : "ready";
  const statusColor = !ready ? theme.danger : (theme.success ?? theme.accent);

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>◍</text>
        <text fg={theme.fgStrong}> MIMIR CINEMA</text>
        <text fg={theme.dim}> · </text>
        <text fg={theme.muted}>stream night</text>
        <box flexGrow={1} />
        <text fg={statusColor}>●</text>
        <text fg={theme.muted}> {statusText}</text>
      </box>

      {short ? null : (
        <text fg={theme.dim} flexShrink={0}>
          {truncate("Find and watch movies and series with luffy, fzf and mpv.", contentWidth)}
        </text>
      )}

      <box height={1} flexShrink={0} />

      <box
        border
        borderStyle="rounded"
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
            placeholder="Search movies, series, anything…"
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
          <text fg={theme.dim}>{typed ? "search" : ready ? "Enter find stream" : "tools missing"}</text>
        </box>
      </box>

      {error ? (
        <text fg={theme.danger} flexShrink={0}>
          {truncate(error, contentWidth)}
        </text>
      ) : null}

      <box flexDirection="row" height={1} flexShrink={0} alignItems="center">
        <box flexDirection="row" onMouseDown={toggleSeries}>
          <text fg={series ? theme.accent : theme.muted}>{series ? "▣" : "▢"}</text>
          <text fg={series ? theme.fgStrong : theme.muted}> TV episode options</text>
        </box>
        <box width={2} />
        {series ? (
          <>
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
          </>
        ) : null}
        <box flexGrow={1} />
        <text fg={theme.dim}>{series ? "season and episodes optional" : "s toggles"}</text>
      </box>

      <box flexDirection="row" height={1} flexShrink={0} alignItems="center">
        {MOVIE_COLLECTIONS.map((item, index) => {
          const selectedTab = index === collectionIndex;
          return (
            <box
              key={item.id}
              paddingRight={2}
              flexDirection="row"
              onMouseDown={() => chooseCollection(index)}
            >
              <text fg={selectedTab ? theme.accent : theme.muted}>
                {selectedTab ? "▎" : " "}
                {item.label}
              </text>
              <text fg={theme.dim}> {item.picks.length}</text>
            </box>
          );
        })}
        <box flexGrow={1} />
        <text fg={theme.dim}>
          {picks.length} {picks.length === 1 ? "title" : "titles"}
        </text>
      </box>

      <box height={1} flexShrink={0} />

      <box flexGrow={1} minHeight={1} flexDirection={wide ? "row" : "column"}>
        <box
          flexGrow={1}
          minWidth={1}
          flexDirection="column"
          paddingRight={wide ? 2 : 0}
          minHeight={wide ? undefined : 6}
        >
          <scrollbox
            ref={gridRef}
            flexGrow={1}
            minHeight={1}
            scrollY
            verticalScrollbarOptions={SCROLLBAR_OPTIONS}
          >
            <PosterGrid
              picks={picks}
              artwork={artwork}
              selected={pickIndex}
              metrics={metrics}
              onSelect={choosePick}
            />
          </scrollbox>
        </box>

        {wide ? (
          <DetailPanel
            selection={selection}
            art={selectionArt}
            width={detailWidth}
            short={short}
            compact={compact}
            series={series}
            preview={preview}
            deps={deps}
            missing={missing}
            error={error}
            onPlay={() => launch()}
          />
        ) : null}
      </box>

      {wide ? null : (
        <box flexDirection="column" flexShrink={0} paddingTop={1}>
          <DetailSummary
            selection={selection}
            art={selectionArt}
            series={series}
            deps={deps}
            missing={missing}
            onPlay={() => launch()}
          />
        </box>
      )}

      <box height={1} flexShrink={0} />
      <ShortcutBar
        width={width}
        compact={width < 96}
        focus={focus}
        series={series}
        ready={ready}
      />
      <box height={1} />
    </box>
  );
}

function PosterGrid({
  picks,
  artwork,
  selected,
  metrics,
  onSelect,
}: {
  picks: readonly MoviePick[];
  artwork: Record<string, MovieArtwork>;
  selected: number;
  metrics: ReturnType<typeof posterGrid>;
  onSelect: (index: number) => void;
}) {
  const rows: Array<Array<{ pick: MoviePick; index: number }>> = [];
  picks.forEach((pick, index) => {
    const row = Math.floor(index / metrics.columns);
    if (!rows[row]) rows[row] = [];
    rows[row]!.push({ pick, index });
  });

  return (
    <box flexDirection="column">
      {rows.map((row, rowIndex) => (
        <box
          key={rowIndex}
          flexDirection="row"
          height={metrics.cardHeight}
          gap={metrics.gap}
          marginBottom={1}
        >
          {row.map(({ pick, index }) => (
            <PosterCard
              key={`${pick.query}-${index}`}
              id={`cinema-card-${index}`}
              pick={pick}
              art={artwork[artKey(pick)]}
              selected={index === selected}
              metrics={metrics}
              onSelect={() => onSelect(index)}
            />
          ))}
          {row.length < metrics.columns ? <box flexGrow={1} /> : null}
        </box>
      ))}
    </box>
  );
}

function PosterCard({
  id,
  pick,
  art,
  selected,
  metrics,
  onSelect,
}: {
  id: string;
  pick: MoviePick;
  art: MovieArtwork | undefined;
  selected: boolean;
  metrics: ReturnType<typeof posterGrid>;
  onSelect: () => void;
}) {
  const [hover, setHover] = useState(false);
  const borderColor = selected ? theme.accent : hover ? theme.borderActive : theme.border;

  return (
    <box
      id={id}
      width={metrics.cardWidth}
      height={metrics.cardHeight}
      flexShrink={0}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={borderColor}
      backgroundColor={selected ? theme.surface : theme.surfaceSoft}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
                    onMouseDown={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      {art?.poster ? (
        <image
          source={art.poster}
          fit="cover"
          width={metrics.posterWidth}
          height={metrics.posterHeight}
        />
      ) : (
        <PosterPlaceholder title={pick.title} metrics={metrics} />
      )}
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1} flexDirection="row">
        <text fg={selected ? theme.fgStrong : theme.fg}>
          {truncate(pick.title, metrics.posterWidth - 2)}
        </text>
        <box flexGrow={1} />
        {selected ? <text fg={theme.accent}>▸</text> : null}
      </box>
      <box height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg={theme.dim}>{truncate(pickMeta(pick), metrics.posterWidth - 2)}</text>
      </box>
    </box>
  );
}

/**
 * A drawn stand-in when a title has no cached artwork. It is deliberately
 * typographic instead of a stock image so two films never look alike.
 */
function PosterPlaceholder({
  title,
  metrics,
}: {
  title: string;
  metrics: ReturnType<typeof posterGrid>;
}) {
  return (
    <box
      width={metrics.posterWidth}
      height={metrics.posterHeight}
      backgroundColor={theme.accentSoft}
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
    >
      <text fg={theme.accent}>{posterInitials(title)}</text>
      {metrics.posterHeight >= 9 ? <text fg={theme.dim}>no artwork</text> : null}
    </box>
  );
}

function DetailPanel({
  selection,
  art,
  width,
  short,
  compact,
  series,
  preview,
  deps,
  missing,
  error,
  onPlay,
}: {
  selection: CinemaSelection | null;
  art: MovieArtwork | null;
  width: number;
  short: boolean;
  compact: boolean;
  series: boolean;
  preview: string;
  deps: MovieDependencyStatus;
  missing: string[];
  error: string | null;
  onPlay: () => void;
}) {
  const inner = Math.max(12, width - 2);
  const textWidth = Math.max(8, inner - 2);
  const backdropHeight = short ? 6 : Math.max(7, Math.min(11, Math.round(inner * 0.32)));
  const ready = missing.length === 0;
  const title = selection?.title ?? "Nothing selected";
  const meta = selection
    ? [selection.year ? String(selection.year) : null, selection.kind]
        .filter(Boolean)
        .join(" · ")
    : "search or choose a poster";
  const synopsis = art?.synopsis ?? null;

  return (
    <box
      width={width}
      flexShrink={0}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.border}
      backgroundColor={theme.surfaceSoft}
    >
      {art?.poster ? (
        <image source={art.poster} fit="cover" width={inner} height={backdropHeight} />
      ) : (
        <box
          width={inner}
          height={backdropHeight}
          backgroundColor={theme.accentSoft}
          alignItems="center"
          justifyContent="center"
          flexDirection="column"
        >
          <text fg={theme.accent}>{posterInitials(title)}</text>
          {backdropHeight >= 8 ? <text fg={theme.dim}>artwork unavailable</text> : null}
        </box>
      )}

      <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1} paddingTop={1}>
        <text fg={theme.fgStrong}>{truncate(title, textWidth)}</text>
        <text fg={theme.muted}>
          {truncate(meta, textWidth)}
          {series ? " · episode options" : ""}
        </text>

        {compact || !synopsis ? null : (
          <>
            <box height={1} flexShrink={0} />
            <text fg={theme.muted} wrapMode="word">
              {truncate(synopsis, textWidth * (short ? 3 : 5))}
            </text>
          </>
        )}

        <box height={1} flexShrink={0} />

        {error ? <text fg={theme.danger}>{truncate(error, textWidth)}</text> : null}

        <box
          height={1}
          flexShrink={0}
          flexDirection="row"
          backgroundColor={ready ? theme.accent : theme.surface}
          paddingLeft={1}
          paddingRight={1}
          onMouseDown={onPlay}
        >
          <text fg={ready ? theme.bg : theme.muted}>
            {ready ? "▶  Find stream" : "Tools missing"}
          </text>
          <box flexGrow={1} />
          <text fg={ready ? theme.bg : theme.dim}>{selection ? "Enter" : "-"}</text>
        </box>

        <box height={1} flexShrink={0} />
        <text fg={theme.dim}>luffy searches → fzf selects → mpv plays</text>

        <box height={1} flexShrink={0} flexDirection="row">
          <ToolDot label="luffy" ok={deps.luffy} />
          <box width={2} />
          <ToolDot label="fzf" ok={deps.fzf} />
          <box width={2} />
          <ToolDot label="mpv" ok={deps.mpv} />
        </box>

        {missing.length > 0 ? (
          <>
            <text fg={theme.danger}>{truncate(`Missing ${missing.join(", ")}`, textWidth)}</text>
            {compact ? null : <text fg={theme.dim}>luffy releases · apt install mpv fzf</text>}
          </>
        ) : compact ? null : (
          <text fg={theme.dim}>{truncate(preview, textWidth)}</text>
        )}
        <box flexGrow={1} minHeight={0} />
        <box height={1} flexShrink={0} />
      </box>
    </box>
  );
}

function DetailSummary({
  selection,
  art,
  series,
  deps,
  missing,
  onPlay,
}: {
  selection: CinemaSelection | null;
  art: MovieArtwork | null;
  series: boolean;
  deps: MovieDependencyStatus;
  missing: string[];
  onPlay: () => void;
}) {
  const ready = missing.length === 0;
  const title = selection?.title ?? "Nothing selected";
  const meta = selection
    ? [selection.year ? String(selection.year) : null, selection.kind, series ? "episode options" : null]
        .filter(Boolean)
        .join(" · ")
    : "search or choose a poster";

  return (
    <box flexDirection="row" minHeight={4}>
      {art?.poster ? (
        <image source={art.poster} fit="cover" width={10} height={5} />
      ) : (
        <box width={10} height={5} backgroundColor={theme.accentSoft} alignItems="center" justifyContent="center">
          <text fg={theme.accent}>{posterInitials(title)}</text>
        </box>
      )}
      <box width={2} />
      <box flexDirection="column" flexGrow={1} minWidth={1}>
        <text fg={theme.fgStrong}>{truncate(title, 40)}</text>
        <text fg={theme.muted}>{truncate(meta, 40)}</text>
        <box flexDirection="row" alignItems="center">
          <box
            flexDirection="row"
            backgroundColor={ready ? theme.accent : theme.surface}
            paddingLeft={1}
            paddingRight={1}
            onMouseDown={onPlay}
          >
            <text fg={ready ? theme.bg : theme.muted}>{ready ? "▶ Find stream" : "Tools missing"}</text>
          </box>
          <box width={2} />
          <ToolDot label="luffy" ok={deps.luffy} />
          <box width={1} />
          <ToolDot label="fzf" ok={deps.fzf} />
          <box width={1} />
          <ToolDot label="mpv" ok={deps.mpv} />
        </box>
      </box>
    </box>
  );
}

function ToolDot({ label, ok }: { label: string; ok: boolean }) {
  return (
    <text>
      <span fg={ok ? (theme.success ?? theme.accent) : theme.danger}>{ok ? "●" : "○"}</span>
      <span fg={theme.muted}> {label}</span>
    </text>
  );
}

function ShortcutBar({
  width,
  compact,
  focus,
  series,
  ready,
}: {
  width: number;
  compact: boolean;
  focus: Focus;
  series: boolean;
  ready: boolean;
}) {
  const hints: Array<[string, string]> = focus === "query"
    ? [
        ["type", "search"],
        ["Enter", ready ? "find stream" : "check tools"],
        ["Esc", "leave field"],
      ]
    : [
        ["/", "search"],
        ["Enter", "find stream"],
        ["j k h l", "move"],
        ["Tab", "category"],
        ["s", series ? "series off" : "series on"],
        ["?", "shortcuts"],
      ];
  // Drop hints from the right before the engine label collides with them.
  const room = width - (width >= 96 ? 26 : 4);
  let visible = hints;
  while (visible.length > 1) {
    const length = visible.reduce((total, [key, label]) => total + key.length + label.length + 3, 0);
    if (length <= room) break;
    visible = visible.slice(0, -1);
  }

  return (
    <box
      height={1}
      flexShrink={0}
      flexDirection="row"
      backgroundColor={theme.surfaceSoft}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={theme.dim} wrapMode="none">
        {visible.map(([key, label], index) => (
          <span key={`${key}-${label}`}>
            {index > 0 ? "  " : ""}
            <span fg={theme.fgStrong}>{key}</span> {label}
          </span>
        ))}
      </text>
      <box flexGrow={1} />
      {width >= 96 ? (
        <box maxWidth={Math.max(10, Math.floor(width / 3))}>
          <text fg={theme.dim} wrapMode="none">
            cinema · luffy · mpv
          </text>
        </box>
      ) : null}
    </box>
  );
}
