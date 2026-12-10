import type { LayoutProps, Metadata } from "@farm.js/core";
import "./globals.css";

const siteUrl = "https://mimir.atnatewos.dev";
const repoUrl = "https://github.com/Atnatewoss/Mimir";
const description =
  "Mimir is a keyboard-first terminal workspace for Linux. Real shells and Neovim run in PTYs, with system health, files, notes, movies and projects in one compact workspace.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Mimir | Keyboard-first terminal workspace for Linux",
    template: "%s | Mimir",
  },
  description,
  keywords: [
    "Mimir",
    "terminal workspace",
    "Linux terminal workspace",
    "keyboard-first terminal",
    "TUI workspace",
    "terminal UI for Linux",
    "terminal dashboard",
    "tmux alternative",
    "terminal multiplexer alternative",
    "OpenTUI",
    "developer terminal tools",
    "Neovim terminal",
  ],
  authors: [{ name: "Atnatewos", url: "https://github.com/Atnatewoss" }],
  creator: "Atnatewos",
  publisher: "Atnatewos",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: "Mimir",
    locale: "en_US",
    url: "/",
    title: "Mimir | Keyboard-first terminal workspace for Linux",
    description,
  },
  twitter: {
    card: "summary_large_image",
    title: "Mimir | Keyboard-first terminal workspace for Linux",
    description,
    images: ["og.png"],
  },
  jsonLd: [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Mimir",
      alternateName: "Mimir terminal workspace",
      description,
      applicationCategory: "DeveloperApplication",
      applicationSubCategory: "Terminal workspace",
      operatingSystem: "Linux",
      url: siteUrl,
      downloadUrl: repoUrl,
      codeRepository: repoUrl,
      license: `${repoUrl}/blob/main/LICENSE`,
      image: `${siteUrl}/mimir.png`,
      screenshot: `${siteUrl}/shots/movies.svg`,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      author: { "@type": "Person", name: "Atnatewos", url: "https://github.com/Atnatewoss" },
      sameAs: [repoUrl],
    },
  ],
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
        <meta name="theme-color" content="#0e1014" />
        <meta name="color-scheme" content="dark light" />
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
