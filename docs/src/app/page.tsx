import type { Metadata } from "@farm.js/core";
import { isDev } from "../lib/env";

const repoUrl = "https://github.com/Atnatewoss/Mimir";

const sections = [
  {
    name: "Terminal",
    copy: "Real PTYs: splits, sessions, scrollback and Neovim. The first thing on the bar because it is the thing you use most.",
  },
  {
    name: "System",
    copy: "Health, device, load, top tasks, disks and weather from /proc and /sys. One rail holds Overview, Processes, Containers and Network.",
  },
  {
    name: "Files",
    copy: "Your real filesystem, with inline image and MP4/H.264 previews. Documents keep their bytes and open in their own application.",
  },
  {
    name: "Browser",
    copy: "An in-process engine with grouped bookmarks and a text reader. A real browser is one key away.",
  },
  {
    name: "Notes",
    copy: "Markdown and text open in an editor inside Mimir. Dates read Oct 20, 2026.",
  },
  {
    name: "Movies",
    copy: "luffy search, an fzf picker and mpv playback in its own window.",
  },
  {
    name: "Identities",
    copy: "Local accounts and the AI models on this machine, opened from the palette. Metadata only, never credentials.",
  },
  {
    name: "Settings",
    copy: "The config file as a document. It warns about problems and validates before writing, then reloads without a restart.",
  },
];

const principles = [
  {
    index: "01",
    title: "One bar, one rail",
    copy: "The top bar is a flat list in the order the work happens, Terminal first. Only System has a rail, so the machine views share one place and every other section gets the full width.",
  },
  {
    index: "02",
    title: "Health is a color with a number",
    copy: "Green is normal, yellow wants a glance, orange is busy, red needs attention. The value and the bar are always visible, so color is never the only signal.",
  },
  {
    index: "03",
    title: "Notes are files, editing is in place",
    copy: "Markdown and text edit inside Mimir. PDFs, Word documents, drawings and images keep their bytes and open in their real application.",
  },
  {
    index: "04",
    title: "Orchestrate, do not reimplement",
    copy: "Shells, Neovim, mpv and xdg-open stay themselves. Missing tools are reported where they are used, never faked.",
  },
];

const keys = [
  ["Alt+1 to Alt+6", "Go to a top tab, Terminal first"],
  ["[ / ]", "Next or previous System view"],
  ["Ctrl+Tab", "Cycle the top bar"],
  ["Alt+N", "New session beside the current one"],
  ["Alt+P", "Command palette: actions, sections, identities, projects"],
  ["Ctrl+,", "Settings"],
  ["Alt+T", "Cycle themes"],
  ["Alt+Q", "Quit"],
  ["?", "Shortcuts overlay"],
  ["Ctrl+G", "Terminal prefix, then splits and focus"],
];

const faqs = [
  {
    question: "Is Mimir a terminal emulator?",
    answer:
      "No. Mimir is a terminal workspace for Linux. Real shells and Neovim run in PTYs, mpv plays video in its own window, and documents open in their own applications. The in-process browser is the exception.",
  },
  {
    question: "Does Mimir replace tmux or a terminal multiplexer?",
    answer:
      "No. Mimir keeps splits, sessions and scrollback beside its other sections, but it is not a remote attach and detach multiplexer. Keep tmux or your current multiplexer when you need that workflow.",
  },
  {
    question: "What does Mimir need to run on Linux?",
    answer:
      "Linux, Bun 1.4 or newer and a shell. Neovim, mpv, luffy, fzf, lazydocker, git, gh and the Bitwarden CLI are optional. Missing tools are reported where they are used, never faked.",
  },
  {
    question: "Does Mimir store passwords or API keys?",
    answer:
      "No. Identities keeps account metadata only, never credentials. Vault talks to Bitwarden through the bw CLI and copies one field at a time, so secrets are never rendered or saved by Mimir.",
  },
  {
    question: "Can I change the keys, theme and configuration?",
    answer:
      "Yes. Mimir reads config.json, validates it in the Settings section and reloads it without a restart. Chords, notes directory, browser bookmarks and JSON theme plugins are configurable.",
  },
];

export const metadata: Metadata = {
  jsonLd: [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ],
};

const themeOptions = [
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
  { mode: "system", label: "System" },
] as const;

type ThemeMode = (typeof themeOptions)[number]["mode"];

/** The trigger shows one glyph at a time; the menu pairs each with its label. */
function ThemeGlyph({ mode }: { mode: ThemeMode }) {
  if (mode === "light") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  if (mode === "dark") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export const dynamic = "force-static";

export default function HomePage() {
  return (
    <div className="landing">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <nav className="wrap site-nav" aria-label="Main">
          <a className="brand" href="/" aria-current="page">
            <img className="brand-mark" src="/logo-badge.png" alt="" width="24" height="24" />
            <span>Mimir</span>
          </a>
          <a href="/docs">Docs</a>
          <a href={repoUrl}>GitHub</a>
          <a href="#install">Install</a>
          {isDev && <a href="/dev-view">Dev view</a>}
          <div className="header-tools">
            <span className="header-meta">TUI workspace for Linux</span>
            <div className="theme-control" data-theme-control>
              <button
                type="button"
                className="theme-trigger"
                data-theme-trigger
                data-mode="system"
                aria-label="Theme"
                aria-haspopup="menu"
                aria-expanded="false"
              >
                {themeOptions.map((option) => (
                  <span key={option.mode} className="theme-glyph" data-mode={option.mode}>
                    <ThemeGlyph mode={option.mode} />
                  </span>
                ))}
              </button>
              <div className="theme-menu" data-theme-menu role="menu" aria-label="Theme" hidden>
                {themeOptions.map((option) => (
                  <button
                    key={option.mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked="false"
                    data-theme-choice={option.mode}
                  >
                    <ThemeGlyph mode={option.mode} />
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </nav>
      </header>

      <main id="main">
        <div className="wrap">
          <section className="hero">
            <p className="eyebrow">Keyboard first</p>
            <h1>Mimir</h1>
            <h2 className="hero-line">
              A terminal workspace for Linux. Real shells first, the state of the machine one
              keystroke away, and one flat top bar for everything else.
            </h2>
            <div className="hero-actions">
              <a className="button" href="#install">
                Install for Linux
              </a>
              <a className="text-link" href="/docs">
                Read the docs
              </a>
              <a className="text-link" href={repoUrl}>
                GitHub
              </a>
            </div>
          </section>

          <figure className="shot">
            <div className="shot-chrome">
              <span className="shot-title">mimir / system / overview</span>
              <span className="shot-meta">145 x 44</span>
            </div>
            <img
              src="/mimir.png"
              alt="Mimir showing the System overview: its rail, green and yellow health meters, device details, top tasks and weather"
              width="1450"
              height="880"
              fetchPriority="high"
            />
          </figure>

          <section className="section">
            <p className="intro">
              <strong>Mimir is a TUI workspace, not a terminal emulator.</strong> It orchestrates
              the tools you already use: shells and Neovim run in real PTYs, mpv plays video in its
              own window, documents open in their own applications. The browser is the exception
              with its own in-process engine.
            </p>

            <dl className="stats">
              <div>
                <dt>Top tabs</dt>
                <dd>6</dd>
                <span>Terminal first</span>
              </div>
              <div>
                <dt>System views</dt>
                <dd>4</dd>
                <span>One rail</span>
              </div>
              <div>
                <dt>Top bar</dt>
                <dd>1</dd>
                <span>Flat by design</span>
              </div>
              <div>
                <dt>License</dt>
                <dd>MIT</dd>
                <span>Linux only</span>
              </div>
            </dl>
          </section>

          <section className="section">
            <h2>What is inside</h2>
            <div className="feature-grid">
              {sections.map((section) => (
                <article className="feature" key={section.name}>
                  <h3>{section.name}</h3>
                  <p>{section.copy}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section">
            <h2>Why it is shaped this way</h2>
            <div className="principles">
              {principles.map((principle) => (
                <article className="principle" key={principle.index}>
                  <span className="index">{principle.index}</span>
                  <h3>{principle.title}</h3>
                  <p>{principle.copy}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="section" id="install">
            <h2>Install</h2>
            <p className="lede">
              Linux, Bun 1.4 or newer and a shell. Optional tools are detected when they are used:
              Neovim, mpv, luffy, fzf, lazydocker, git, gh and the Bitwarden CLI.
            </p>

            <div className="install-list">
              <div className="install-item">
                <div className="install-head">
                  <span className="install-label">Release binary</span>
                  <span className="install-note">Linux x64 · about 150 MB</span>
                </div>
                <pre className="code-block">
                  <code>{`curl -LO ${repoUrl}/releases/latest/download/mimir-linux-x64
curl -LO ${repoUrl}/releases/latest/download/mimir-linux-x64.sha256
sha256sum -c mimir-linux-x64.sha256
chmod +x mimir-linux-x64`}</code>
                </pre>
              </div>
              <div className="install-item">
                <div className="install-head">
                  <span className="install-label">From source</span>
                  <span className="install-note">Bun 1.4 or newer</span>
                </div>
                <pre className="code-block">
                  <code>{`git clone ${repoUrl}.git
cd Mimir
bun install
bun run build`}</code>
                </pre>
              </div>

              <div className="install-item">
                <div className="install-head">
                  <span className="install-label">Daily use</span>
                  <span className="install-note">standalone binary</span>
                </div>
                <pre className="code-block">
                  <code>{`./dist/mimir            # restore the last layout
./dist/mimir --fresh    # start with one clean shell
./dist/mimir --layout api
./dist/mimir --check-config`}</code>
                </pre>
              </div>
            </div>
          </section>

          <section className="section">
            <h2>Keys, in one screen</h2>
            <table className="key-table">
              <thead>
                <tr>
                  <th scope="col">Keys</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {keys.map(([combination, action]) => (
                  <tr key={combination}>
                    <td>
                      <code>{combination}</code>
                    </td>
                    <td>{action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="section" id="faq">
            <h2>Questions</h2>
            <dl className="faq">
              {faqs.map((item) => (
                <div key={item.question}>
                  <dt>{item.question}</dt>
                  <dd>{item.answer}</dd>
                </div>
              ))}
            </dl>
          </section>

          <aside className="status">
            <p>
              <strong>Early, and honest about it.</strong> Mimir is a young project. Layouts are
              snapshots, not sockets, and desktop notifications are in-TUI only. The Browser cannot
              select text, upload or drag and drop yet, and Files does not render PDFs inline.
              Everything missing is reported where it is used.
            </p>
          </aside>

          <footer className="site-footer">
            <div className="footer-inner">
              <span>MIT licensed. Linux only. Made with OpenTUI.</span>
              <nav className="footer-links" aria-label="Footer">
                <a href="/docs">Docs</a>
                <a href="/docs/architecture">Architecture</a>
                <a href="/docs/navigation">Keys</a>
                <a href="/docs/configuration">Configuration</a>
                <a href="/docs/themes">Themes</a>
                <a href={repoUrl}>GitHub</a>
                <a href={`${repoUrl}/blob/main/LICENSE`}>License</a>
              </nav>
            </div>
          </footer>
        </div>
      </main>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function () {
  var control = document.querySelector("[data-theme-control]");
  var trigger = control && control.querySelector("[data-theme-trigger]");
  var menu = control && control.querySelector("[data-theme-menu]");
  var options = menu ? Array.prototype.slice.call(menu.querySelectorAll("[data-theme-choice]")) : [];
  var theme = window.__MIMIR_THEME__;
  if (!control || !trigger || !menu || !theme) return;
  function close() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }
  function paint() {
    var mode = document.documentElement.dataset.themeMode || "system";
    trigger.dataset.mode = mode;
    options.forEach(function (option) {
      option.setAttribute("aria-checked", String(option.dataset.themeChoice === mode));
    });
  }
  trigger.addEventListener("click", function () {
    if (!menu.hidden) {
      close();
      return;
    }
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    paint();
  });
  options.forEach(function (option) {
    option.addEventListener("click", function () {
      theme.set(option.dataset.themeChoice);
      close();
    });
  });
  document.addEventListener("click", function (event) {
    if (!control.contains(event.target)) close();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") close();
  });
  document.addEventListener("mimir:themechange", paint);
  paint();
})();`,
        }}
      />
    </div>
  );
}
