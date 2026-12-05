/**
 * YouTube discovery through yt-dlp.
 *
 * Mimir never scrapes the web: it asks yt-dlp for metadata and hands playback
 * to mpv. Both are optional; the module reports what is missing.
 */

export interface VideoResult {
  id: string;
  title: string;
  uploader: string;
  durationSeconds: number | null;
  url: string;
}

export interface SearchOutcome {
  ok: boolean;
  results: VideoResult[];
  error?: string;
}

interface YtDlpEntry {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
  url?: string;
  webpage_url?: string;
}

export function youtubeUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

export async function searchYouTube(query: string, limit = 10, timeoutMs = 25_000): Promise<SearchOutcome> {
  const trimmed = query.trim();
  if (trimmed.length === 0) return { ok: false, results: [], error: "Type a search first" };

  const args = [
    "--flat-playlist",
    "--dump-json",
    "--no-warnings",
    "--ignore-config",
    "--playlist-end",
    String(limit),
    `ytsearch${limit}:${trimmed}`,
  ];

  try {
    const proc = Bun.spawn(["yt-dlp", ...args], {
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
      env: { ...process.env },
    });
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    }, timeoutMs);

    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    clearTimeout(timer);

    if (code !== 0) {
      const detail = stderr.trim().split("\n").filter(Boolean).pop();
      return { ok: false, results: [], error: detail ? `yt-dlp: ${detail}` : "yt-dlp failed" };
    }

    const results: VideoResult[] = [];
    for (const line of stdout.split("\n")) {
      const text = line.trim();
      if (!text) continue;
      try {
        const entry = JSON.parse(text) as YtDlpEntry;
        if (!entry.id || !entry.title) continue;
        results.push({
          id: entry.id,
          title: entry.title,
          uploader: entry.uploader ?? entry.channel ?? "",
          durationSeconds: typeof entry.duration === "number" ? entry.duration : null,
          url: entry.webpage_url ?? entry.url ?? youtubeUrl(entry.id),
        });
      } catch {
        // A malformed line should not discard the rest of the results.
      }
    }
    if (results.length === 0) return { ok: false, results: [], error: "No results" };
    return { ok: true, results };
  } catch (error) {
    return { ok: false, results: [], error: error instanceof Error ? error.message : String(error) };
  }
}
