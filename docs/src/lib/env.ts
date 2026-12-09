/// <reference types="vite/client" />

// Build-time environment for the docs site.
// Farm loads .env files into process.env before the app is evaluated, and
// Vercel injects VERCEL and VERCEL_ENV while it builds the deployment.
const nodeEnv = process.env.NODE_ENV ?? "development";
const vercelEnv = process.env.VERCEL_ENV;

// On by default under `farm dev`. `DEV_VIEW=1` opts a build in too, which is
// how a Vercel Preview or Development deployment gets the page. Production
// leaves it unset.
export const isDev = import.meta.env.DEV || process.env.DEV_VIEW === "1";

// True on Vercel, for production and preview deployments alike.
export const isVercel = process.env.VERCEL === "1" || Boolean(vercelEnv);

// The most specific name available: "development", "preview" or "production".
export const environment = vercelEnv ?? nodeEnv;
