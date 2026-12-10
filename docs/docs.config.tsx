import { defineDocs } from "@farming-labs/docs";
import { darksharp } from "@farming-labs/theme/darksharp";

// Site-wide docs configuration, powered by the @farming-labs/farmjs framework.
// Farm auto-detects the installed adapter (because farm.config.ts sets
// `docs: { enabled: true }`), loads this file, and serves Markdown from
// src/app/docs.
//
// This typed config takes priority over docs.json. Keep docs.json in sync as
// the language-agnostic manifest: it is the fallback for frameworkless / non
// JS-TS setups and the source the docs cloud reads.
const siteUrl = "https://mimir.atnatewos.dev";
const repoUrl = "https://github.com/Atnatewoss/Mimir";

const brand = (
  <span className="mimir-nav-brand">
    <img src="/logo-badge.png" alt="" width="24" height="24" />
    <span>Mimir</span>
  </span>
);

export default defineDocs({
  entry: "docs",
  docsPath: "/docs",
  metadata: {
    titleTemplate: "%s | Mimir Docs",
    description:
      "Mimir documentation: navigation and keys, configuration, themes, system views, files, browser, notes, movies, projects, Vault and Identities.",
    twitterCard: "summary_large_image",
  },
  og: {
    enabled: true,
    type: "static",
    defaultImage: "/og.png",
  },
  theme: darksharp({
    ui: {
      typography: {
        font: {
          h1: { size: "1.85rem" },
          h2: { size: "1.35rem" },
          h3: { size: "1.15rem" },
          h4: { size: "1.05rem" },
          body: { size: "0.9375rem", lineHeight: "1.7" },
          small: { size: "0.8125rem" },
        },
      },
    },
  }),
  // The wordmark at the top of the sidebar is already the way home, so the
  // sidebar carries navigation only.
  nav: {
    title: brand,
    url: "/",
  },
  // GitHub sits in the sidebar footer beside the theme switch, so the top of the
  // sidebar stays navigation only.
  sidebar: {
    footer: (
      <a className="mimir-sidebar-github" href={repoUrl} target="_blank" rel="noreferrer noopener">
        GitHub
      </a>
    ),
  },
  ordering: [
    { slug: "architecture" },
    { slug: "navigation" },
    { slug: "configuration" },
    { slug: "system" },
    { slug: "containers" },
    { slug: "browser" },
    { slug: "files" },
    { slug: "notes" },
    { slug: "kanban" },
    { slug: "movies" },
    { slug: "project" },
    { slug: "vault" },
    { slug: "profile" },
    { slug: "themes" },
  ],
  search: {
    provider: "simple",
    enabled: true,
    maxResults: 12,
  },
  themeToggle: {
    enabled: true,
    mode: "light-dark-system",
  },
  llmsTxt: {
    enabled: true,
    baseUrl: siteUrl,
    siteTitle: "Mimir Docs",
    siteDescription:
      "Documentation for Mimir, a keyboard-first terminal workspace for Linux.",
  },
  sitemap: {
    enabled: true,
    baseUrl: siteUrl,
  },
  robots: {
    enabled: true,
    baseUrl: siteUrl,
    ai: "allow",
  },
});
