import type { LayoutProps, Metadata } from "@farm.js/core";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mimir - a keyboard-first terminal workspace",
  description:
    "A terminal workspace for Linux: real shells first, the state of the machine one keystroke away, and one flat top bar for everything else.",
  icons: {
    icon: [{ url: "/logo-badge.png", type: "image/png", sizes: "230x230" }],
  },
};

export default function RootLayout({ children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function () {
  var root = document.documentElement;
  var modes = ["light", "dark", "system"];
  var media = window.matchMedia("(prefers-color-scheme: dark)");
  function isMode(value) {
    return modes.indexOf(value) !== -1;
  }
  function readMode() {
    try {
      var value = localStorage.getItem("theme");
      if (isMode(value)) return value;
    } catch (error) {}
    return "system";
  }
  function resolved(mode) {
    return mode === "system" ? (media.matches ? "dark" : "light") : mode;
  }
  function paint(mode) {
    var theme = resolved(mode);
    root.classList.remove("light", "dark");
    root.classList.add(theme);
    root.dataset.theme = theme;
    root.dataset.themeMode = mode;
    root.style.colorScheme = theme;
    document.dispatchEvent(
      new CustomEvent("mimir:themechange", {
        detail: { mode: mode, theme: theme },
      }),
    );
  }
  window.__MIMIR_THEME__ = {
    get: function () {
      return root.dataset.themeMode || readMode();
    },
    set: function (mode) {
      if (!isMode(mode)) return;
      try {
        localStorage.setItem("theme", mode);
      } catch (error) {}
      if (window.__FARM_THEME__ && typeof window.__FARM_THEME__.setTheme === "function") {
        try {
          window.__FARM_THEME__.setTheme(mode);
        } catch (error) {}
      }
      paint(mode);
    },
  };
  paint(readMode());
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", function () {
      if ((root.dataset.themeMode || "system") === "system") paint("system");
    });
  }
})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
