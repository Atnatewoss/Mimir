import { defineConfig } from "@farm.js/core";

export default defineConfig({
  theme: {
    default: "dark",
  },
  // Docs are powered by the @farming-labs/farmjs framework. Farm auto-detects
  // the installed adapter and reads docs.config.ts (docs.json is kept as a
  // language-agnostic fallback/manifest); content lives in src/app/docs.
  docs: {
    enabled: true,
    // Docs change only with a deploy, so the build renders each page once.
    prerender: true,
    // The docs renderer writes its own head; this is its icon hook.
    favicon: "/logo-badge.png",
  },
});
