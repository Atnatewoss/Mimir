import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listProjectFiles } from "../src/services/editor/project-files";
import { editorThemeArgs, editorThemePath, isVimEditor } from "../src/services/editor/theme";
import { classifyFile, displayPath, formatFileSize, listDirectory, parentDirectory, readTextPreview } from "../src/services/files/files";
import {
  createNote,
  formatNoteDate,
  isEditableNote,
  listNotes,
  noteAge,
  notePreview,
  readNote,
  saveNote,
} from "../src/services/notes/notes";
import { batteryLevel, healthBar, healthLevel, loadPercent } from "../src/services/system/health";
import {
  containerStateLabel,
  friendlyError,
  parseContainerLine,
  parseStatsLine,
  sortContainers,
} from "../src/services/system/docker";
import { listProcesses, sampleProcesses, sortProcesses, stateLabel } from "../src/services/system/processes";
import {
  formatBitrate,
  formatLinkSpeed,
  formatRate,
  ipv4FromHex,
  parseDefaultRoute,
  parseDns,
  parseNetworkDev,
  parseWireless,
  primaryAddress,
  throughputBetween,
  totalTraffic,
  type NetworkAdapter,
} from "../src/services/network/sample";
import { MOVIE_COLLECTIONS, missingMovieTools, planLuffyCommand } from "../src/services/movies/luffy";
import { detectAccounts, parseGhAuthStatus, parseOllamaList, parseThunderbirdPrefs, sampleAiInventory } from "../src/services/profile/detect";
import {
  DEFAULT_PROFILE_SETTINGS,
  accountSearchText,
  createProfileAccount,
  isDetected,
  loadProfileState,
  saveProfileState,
  type ProfileState,
} from "../src/services/profile/profile-store";
import { cpuPercentBetween, formatBytes, formatUptime, readCpuTimes, sampleSystem } from "../src/services/system/sample";

function temporaryDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe("notes", () => {
  test("creates, lists and previews markdown files", () => {
    const directory = temporaryDirectory("mimir-notes-");
    const first = createNote(directory, "First Note");
    const second = createNote(directory, "First Note");
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first!.path).not.toBe(second!.path);
    expect(readFileSync(first!.path, "utf8")).toContain("# First Note");

    const listed = listNotes(directory);
    expect(listed.map((note) => note.path).sort()).toEqual([first!.path, second!.path].sort());

    writeFileSync(second!.path, "# Second\n\nbody");
    expect(notePreview(second!.path)).toContain("body");
    expect(readNote(second!.path)).toContain("# Second");
  });

  test("uses the configured directory", () => {
    const directory = temporaryDirectory("mimir-notes-dir-");
    createNote(directory, "There");
    expect(listNotes(directory)).toHaveLength(1);
  });

  test("lists text, document, drawing and image formats", () => {
    const directory = temporaryDirectory("mimir-notes-formats-");
    for (const name of ["note.md", "plain.txt", "report.pdf", "letter.docx", "sketch.excalidraw", "scan.png"]) {
      writeFileSync(join(directory, name), "x");
    }
    writeFileSync(join(directory, "ignored.bin"), "x");

    const formats = Object.fromEntries(listNotes(directory).map((note) => [note.fileName, note.format]));
    expect(formats).toEqual({
      "note.md": "markdown",
      "plain.txt": "text",
      "report.pdf": "document",
      "letter.docx": "document",
      "sketch.excalidraw": "drawing",
      "scan.png": "image",
    });
    expect(isEditableNote("markdown")).toBe(true);
    expect(isEditableNote("text")).toBe(true);
    expect(isEditableNote("document")).toBe(false);
  });

  test("shows the contents of an existing folder, subfolders included", () => {
    const directory = temporaryDirectory("mimir-notes-tree-");
    mkdirSync(join(directory, "projects"), { recursive: true });
    mkdirSync(join(directory, "journal"), { recursive: true });
    writeFileSync(join(directory, "root.md"), "# Root\n\nA loose note.\n");
    writeFileSync(join(directory, "projects", "alpha.md"), "# Alpha\n\nShipping the reader.\n");
    writeFileSync(join(directory, "journal", "2026-01-01.md"), "# Journal\n\nA private day.\n");

    const listed = listNotes(directory, { skip: ["journal"] });
    const alpha = listed.find((note) => note.fileName === "alpha.md")!;
    // The folder is part of the entry, and the list carries a snippet so a note
    // is identifiable without opening it.
    expect(alpha.folder).toBe("projects");
    expect(alpha.snippet).toBe("Shipping the reader.");
    expect(listed.find((note) => note.fileName === "root.md")?.folder).toBe("");
    expect(listed.map((note) => note.fileName)).not.toContain("2026-01-01.md");
  });

  test("reads a note age the way a list does", () => {
    const now = new Date(2026, 11, 8, 12).getTime();
    expect(noteAge(now - 30_000, now)).toBe("now");
    expect(noteAge(now - 12 * 60_000, now)).toBe("12m");
    expect(noteAge(now - 3 * 60 * 60_000, now)).toBe("3h");
    expect(noteAge(now - 30 * 60 * 60_000, now)).toBe("yesterday");
  });

  test("shows dates as Oct 20, 2026 and saves edits", () => {
    expect(formatNoteDate(new Date(2026, 9, 20, 12).getTime())).toBe("Oct 20, 2026");
    expect(formatNoteDate(0)).toBe("unknown");

    const directory = temporaryDirectory("mimir-notes-save-");
    const note = createNote(directory, "Editable")!;
    expect(saveNote(note.path, "# Edited\n\nbody")).toBe(true);
    expect(readNote(note.path)).toContain("Edited");
  });
});

describe("project files", () => {
  test("walks a directory without node_modules", () => {
    const root = temporaryDirectory("mimir-files-");
    writeFileSync(join(root, "README.md"), "hi");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "index.ts"), "");
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, "node_modules", "ignored.js"), "");

    const files = listProjectFiles(root);
    expect(files).toContain("README.md");
    expect(files).toContain(join("src", "index.ts"));
    expect(files.some((file) => file.includes("node_modules"))).toBe(false);
  });
});

describe("files", () => {
  test("lists folders first, filters hidden files and classifies media", () => {
    const root = temporaryDirectory("mimir-device-");
    mkdirSync(join(root, "pictures"));
    writeFileSync(join(root, "notes.txt"), "hello\nworld\n");
    writeFileSync(join(root, "clip.mp4"), "not really a video");
    writeFileSync(join(root, "image.png"), "not really an image");
    writeFileSync(join(root, "data.bin"), Buffer.from([0, 1, 2, 255]));
    writeFileSync(join(root, ".hidden"), "secret");

    const listing = listDirectory(root);
    expect(listing.error).toBeNull();
    expect(listing.entries[0]!.isDirectory).toBe(true);
    expect(listing.entries.map((entry) => entry.name)).toEqual(["pictures", "clip.mp4", "data.bin", "image.png", "notes.txt"]);
    expect(listing.entries.some((entry) => entry.hidden)).toBe(false);
    expect(listDirectory(root, true).entries.some((entry) => entry.name === ".hidden")).toBe(true);

    expect(classifyFile(join(root, "clip.mp4"))).toBe("video");
    expect(classifyFile(join(root, "image.png"))).toBe("image");
    expect(classifyFile(join(root, "notes.txt"))).toBe("text");
    expect(classifyFile(join(root, "data.bin"))).toBe("other");
    expect(readTextPreview(join(root, "notes.txt"))).toContain("world");
    expect(parentDirectory("/")).toBeNull();
    expect(displayPath("/home/ada/notes", "/home/ada")).toBe("~/notes");
    expect(formatFileSize(1024)).toBe("1.0 KB");
  });
});

describe("editor theme", () => {
  test("installs the image palette for Vim and Neovim only", () => {
    const data = temporaryDirectory("mimir-editor-theme-");
    const env = { XDG_DATA_HOME: data };
    const path = editorThemePath(env);

    expect(isVimEditor("nvim")).toBe(true);
    expect(isVimEditor("/usr/bin/vim")).toBe(true);
    expect(isVimEditor("nano")).toBe(false);
    expect(editorThemeArgs("nano", env)).toEqual([]);

    const args = editorThemeArgs("nvim", env);
    expect(args.join(" ")).toContain("termguicolors");
    expect(args.join(" ")).toContain(path);
    const theme = readFileSync(path, "utf8");
    expect(theme).toContain("hi Normal");
    expect(theme).toContain("hi @keyword");
    expect(theme).toContain("#ff79c6");
    expect(theme).toContain("#50fa7b");
  });
});

describe("system sampling", () => {
  test("reads real values from /proc", () => {
    const sample = sampleSystem(42);
    expect(sample.memoryTotal).toBeGreaterThan(0);
    expect(sample.cpuCount).toBeGreaterThanOrEqual(1);
    expect(sample.load).toHaveLength(3);
    expect(sample.uptimeSeconds).toBeGreaterThan(0);
    expect(sample.diskTotal).toBeGreaterThan(0);
  });

  test("computes cpu percentages from ticks", () => {
    expect(cpuPercentBetween({ idle: 100, busy: 100 }, { idle: 150, busy: 150 })).toBe(50);
    expect(cpuPercentBetween({ idle: 100, busy: 100 }, { idle: 200, busy: 100 })).toBe(0);
    const times = readCpuTimes();
    expect(times === null || times.idle >= 0).toBe(true);
  });

  test("formats bytes and uptime", () => {
    expect(formatBytes(1024 * 1024)).toBe("1.0 M");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatUptime(3661)).toBe("1h 1m");
    expect(formatUptime(90061)).toBe("1d 1h");
  });

  test("grades resource health from the same thresholds everywhere", () => {
    expect(healthLevel("cpu", 12)).toBe("good");
    expect(healthLevel("cpu", 70)).toBe("warm");
    expect(healthLevel("cpu", 85)).toBe("hot");
    expect(healthLevel("cpu", 99)).toBe("critical");
    expect(healthLevel("swap", 1)).toBe("good");
    expect(batteryLevel(8)).toBe("critical");
    expect(batteryLevel(85)).toBe("good");
    expect(loadPercent(4, 4)).toBe(100);
    expect(loadPercent(2, 4)).toBe(50);
    expect(healthBar(50, 10)).toBe("█████░░░░░");
  });

  test("reads the real process table without sending signals", () => {
    const first = sampleProcesses(null);
    expect(first.processes.length).toBeGreaterThan(0);
    expect(first.processes.some((entry) => entry.pid === process.pid)).toBe(true);
    expect(first.threads).toBeGreaterThan(0);

    const second = sampleProcesses(first);
    expect(second.processes.length).toBeGreaterThan(0);
    expect(second.processes.every((entry) => entry.cpuPercent >= 0)).toBe(true);
    expect(sortProcesses(second.processes, "memory")[0]!.memoryBytes).toBeGreaterThanOrEqual(
      sortProcesses(second.processes, "memory").at(-1)!.memoryBytes,
    );
    expect(stateLabel("R")).toBe("running");
    expect(listProcesses().every((entry) => entry.pid > 0)).toBe(true);
  });
});

function networkAdapter(name: string, rxBytes: number, txBytes: number): NetworkAdapter {
  return {
    name,
    state: "up",
    carrier: true,
    speedMbps: 1000,
    mtu: 1500,
    mac: "00:11:22:33:44:55",
    addresses: [{ family: "IPv4", address: "192.168.1.20", cidr: "192.168.1.20/24" }],
    rxBytes,
    txBytes,
    rxPackets: 0,
    txPackets: 0,
    rxErrors: 0,
    txErrors: 0,
    rxDropped: 0,
    txDropped: 0,
    wireless: null,
  };
}

describe("network sampling", () => {
  test("parses interface counters, routes, DNS and wireless signal", () => {
    const dev = [
      "Inter-|   Receive                                                |  Transmit",
      " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
      "    lo: 999 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0",
      "  eth0: 1000 10 1 2 0 0 0 0 2000 20 3 4 0 0 0 0",
    ].join("\n");
    expect(parseNetworkDev(dev).eth0).toEqual({
      rxBytes: 1000,
      rxPackets: 10,
      rxErrors: 1,
      rxDropped: 2,
      txBytes: 2000,
      txPackets: 20,
      txErrors: 3,
      txDropped: 4,
    });

    const route = [
      "Iface\tDestination\tGateway\t\tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT",
      "eth0\t00000000\t0102A8C0\t\t0003\t0\t0\t600\t00000000\t0\t0\t0",
      "wlan0\t00000000\t0101A8C0\t\t0003\t0\t0\t100\t00000000\t0\t0\t0",
    ].join("\n");
    expect(ipv4FromHex("0102A8C0")).toBe("192.168.2.1");
    expect(parseDefaultRoute(route)).toEqual({ interfaceName: "wlan0", gateway: "192.168.1.1" });

    expect(parseDns("nameserver 1.1.1.1\nnameserver 8.8.8.8\nnameserver 1.1.1.1")).toEqual(["1.1.1.1", "8.8.8.8"]);
    expect(parseWireless("  wlan0: 0000   70.  -42.  -256        0      0      0      0      0        0").wlan0).toEqual({
      quality: 70,
      signalDbm: -42,
    });
  });

  test("turns counter changes into per-interface rates", () => {
    const before = [networkAdapter("eth0", 1000, 2000), networkAdapter("wlan0", 100, 100)];
    const after = [networkAdapter("eth0", 3000, 4000), networkAdapter("wlan0", 50, 50)];
    const rates = throughputBetween(before, after, 2);
    expect(rates.eth0).toEqual({ rxBytesPerSecond: 1000, txBytesPerSecond: 1000 });
    expect(rates.wlan0).toEqual({ rxBytesPerSecond: 0, txBytesPerSecond: 0 });
    expect(throughputBetween(before, after, 0)).toEqual({});
  });

  test("formats rates, link speed and addresses", () => {
    expect(formatRate(1_250_000)).toBe("1.2 MB/s · 10 Mbps");
    expect(formatBitrate(0)).toBe("0 bps");
    expect(formatLinkSpeed(1000)).toBe("1.0 Gbps");
    expect(formatLinkSpeed(100)).toBe("100 Mbps");
    expect(formatLinkSpeed(null)).toBe("unknown");
    const adapter = networkAdapter("eth0", 1024, 2048);
    expect(primaryAddress(adapter)).toBe("192.168.1.20/24");
    expect(totalTraffic(adapter)).toBe("↓ 1.0 KB  ↑ 2.0 KB");
  });
});

describe("luffy integration", () => {
  test("plans movie and series commands", () => {
    const movie = planLuffyCommand("Dune Part Two", false, "2", "1-3");
    expect(movie.ok).toBe(true);
    if (movie.ok) {
      expect(movie.args).toEqual(["Dune Part Two"]);
      expect(movie.preview).toBe('luffy "Dune Part Two"');
    }

    const series = planLuffyCommand("Breaking Bad", true, "1", "3-6");
    expect(series.ok).toBe(true);
    if (series.ok) {
      expect(series.args).toEqual(["Breaking Bad", "--season", "1", "--episodes", "3-6"]);
      expect(series.preview).toBe('luffy "Breaking Bad" --season 1 --episodes 3-6');
    }
  });

  test("rejects empty titles and malformed episode options", () => {
    expect(planLuffyCommand("  ", false, "", "")).toEqual({
      ok: false,
      error: "Type a title or choose one below.",
    });
    const badSeason = planLuffyCommand("The Bear", true, "S2", "");
    expect(badSeason.ok).toBe(false);
    const badRange = planLuffyCommand("The Bear", true, "2", "5-2");
    expect(badRange.ok).toBe(false);
    const badEpisodes = planLuffyCommand("The Bear", true, "2", "two");
    expect(badEpisodes.ok).toBe(false);
  });

  test("exposes modern, classic and television starting points", () => {
    expect(MOVIE_COLLECTIONS.map((collection) => collection.label)).toEqual(["Modern", "Classics", "Television"]);
    expect(MOVIE_COLLECTIONS[2]!.picks.every((pick) => pick.series)).toBe(true);
    expect(missingMovieTools({ luffy: true, mpv: false, fzf: false })).toEqual(["mpv", "fzf"]);
  });
});

describe("profile", () => {
  test("parses git-hosted GitHub accounts without copying the token line", () => {
    const raw = [
      "github.com",
      "  ✓ Logged in to github.com account Atnatewoss (keyring)",
      "  - Active account: true",
      "  - Token: gho_************************************",
    ].join("\n");
    const accounts = parseGhAuthStatus(raw);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      name: "@Atnatewoss",
      handle: "Atnatewoss",
      scope: "remote",
      source: "github",
      url: "https://github.com/Atnatewoss",
    });
    expect(JSON.stringify(accounts)).not.toContain("gho_");
  });

  test("parses Thunderbird identities and Ollama models", () => {
    const prefs = [
      'user_pref("mail.identity.id1.useremail", "atn@example.com");',
      'user_pref("mail.identity.id1.fullName", "Atn");',
      'user_pref("mail.identity.id2.useremail", "other@example.com");',
    ].join("\n");
    const emails = parseThunderbirdPrefs(prefs);
    expect(emails.map((account) => account.handle)).toEqual(["atn@example.com", "other@example.com"]);
    expect(emails[0]!.name).toBe("Atn");

    const models = parseOllamaList(
      [
        "NAME                   ID              SIZE      MODIFIED",
        "llama3.2:3b             a80c4f17acd5    2.0 GB    2 weeks ago",
      ].join("\n"),
    );
    expect(models).toEqual([
      { id: "ollama:llama3.2:3b", name: "llama3.2:3b", provider: "Ollama", scope: "local", detail: "2.0 GB" },
    ]);
  });

  test("saves only manual accounts with private file mode", () => {
    const path = join(temporaryDirectory("mimir-profile-"), "profiles.json");
    const manual = createProfileAccount({
      name: "Personal mail",
      provider: "Proton",
      handle: "me@example.com",
      category: "email",
      scope: "remote",
      url: "https://mail.proton.me",
      note: "primary",
      favorite: true,
    });
    const detected = { ...manual, id: "detected:git", name: "Detected", source: "git" as const };
    const state: ProfileState = {
      accounts: [manual, detected],
      settings: { ...DEFAULT_PROFILE_SETTINGS, detectOllama: false, defaultScope: "remote" },
    };

    saveProfileState(state, path);
    const loaded = loadProfileState(path);
    expect(loaded.accounts).toHaveLength(1);
    expect(loaded.accounts[0]!.id).toBe(manual.id);
    expect(loaded.accounts.some(isDetected)).toBe(false);
    expect(loaded.settings.detectOllama).toBe(false);
    expect(loaded.settings.defaultScope).toBe("remote");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(accountSearchText(loaded.accounts[0]!)).toContain("proton");
  });

  test("normalizes bad records and disables every detector", () => {
    const path = join(temporaryDirectory("mimir-profile-bad-"), "profiles.json");
    writeFileSync(
      path,
      JSON.stringify({
        accounts: [{ name: "Mail", handle: "me@example.com", category: "nope", scope: "elsewhere" }],
        settings: { detectGit: false, defaultScope: "remote" },
      }),
    );
    const loaded = loadProfileState(path);
    expect(loaded.accounts[0]).toMatchObject({ category: "other", scope: "local", source: "manual" });
    expect(loaded.settings.detectGit).toBe(false);
    expect(loaded.settings.defaultScope).toBe("remote");

    expect(
      detectAccounts({ ...DEFAULT_PROFILE_SETTINGS, detectGit: false, detectGithub: false, detectThunderbird: false }),
    ).toEqual([]);
    expect(sampleAiInventory({ ...DEFAULT_PROFILE_SETTINGS, detectOllama: false, detectProviders: false })).toEqual({
      models: [],
      providers: [],
      ollamaAvailable: false,
    });
  });
});

describe("docker containers", () => {
  test("parses a ps row, keeping the first name and state flags", () => {
    const container = parseContainerLine(
      JSON.stringify({
        ID: "3f2a1b",
        Names: "api,api-alias",
        Image: "ghcr.io/acme/api:1.4",
        State: "running",
        Status: "Up 2 hours",
        Ports: "0.0.0.0:8080->8080/tcp",
        CreatedAt: "2026-12-01 10:00:00 +0300 EAT",
      }),
    );
    expect(container).toMatchObject({
      id: "3f2a1b",
      name: "api",
      image: "ghcr.io/acme/api:1.4",
      running: true,
      paused: false,
    });
    expect(container?.status).toBe("Up 2 hours");
  });

  test("rejects malformed rows instead of guessing", () => {
    expect(parseContainerLine("")).toBeNull();
    expect(parseContainerLine("not json")).toBeNull();
    expect(parseContainerLine(JSON.stringify({ ID: "abc" }))).toBeNull();
    expect(parseStatsLine(JSON.stringify({ ID: "abc" }))?.key).toBe("abc");
    expect(parseStatsLine("garbage")).toBeNull();
  });

  test("parses a stats row", () => {
    const parsed = parseStatsLine(
      JSON.stringify({
        ID: "3f2a1b",
        Name: "api",
        CPUPerc: "2.41%",
        MemUsage: "120.4MiB / 7.4GiB",
        MemPerc: "1.59%",
        NetIO: "1.2MB / 340kB",
        BlockIO: "0B / 0B",
        PIDs: "12",
      }),
    );
    expect(parsed?.key).toBe("api");
    expect(parsed?.stats).toMatchObject({ cpuPercent: "2.41%", memoryUsage: "120.4MiB / 7.4GiB", pids: "12" });
  });

  test("running containers sort first, then by name", () => {
    const base = {
      image: "alpine",
      state: "exited",
      status: "",
      ports: "",
      createdAt: "",
      running: false,
      paused: false,
    };
    const sorted = sortContainers([
      { ...base, id: "1", name: "zebra", state: "running", running: true },
      { ...base, id: "2", name: "alpha" },
      { ...base, id: "3", name: "beta", state: "running", running: true },
    ]);
    expect(sorted.map((entry) => entry.name)).toEqual(["beta", "zebra", "alpha"]);
  });

  test("state labels and error text stay short and readable", () => {
    const base = {
      id: "1",
      name: "api",
      image: "alpine",
      status: "",
      ports: "",
      createdAt: "",
      running: false,
      paused: false,
    };
    expect(containerStateLabel({ ...base, state: "paused", paused: true })).toBe("paused");
    expect(containerStateLabel({ ...base, state: "exited" })).toBe("exited");
    expect(containerStateLabel({ ...base, state: "" })).toBe("unknown");
    expect(friendlyError("\nCannot connect to the Docker daemon at unix:///var/run/docker.sock\nsee 'docker ps'")).toBe(
      "Cannot connect to the Docker daemon at unix:///var/run/docker.sock",
    );
    expect(friendlyError("", "fallback")).toBe("fallback");
  });
});
