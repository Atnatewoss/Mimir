/// <reference types="vite/client" />

// Build-time environment for the docs site.
// Farm loads .env files into process.env before the app is evaluated, and
// Vercel injects VERCEL and VERCEL_ENV while it builds the deployment.
const nodeEnv = process.env.NODE_ENV ?? "development";
const vercelEnv = process.env.VERCEL_ENV;

// `import.meta.env.DEV` is inlined by Vite, so the production server keeps the
// page hidden even when NODE_ENV is not set at runtime.
export const isDev = import.meta.env.DEV;

// True on Vercel, for production and preview deployments alike.
export const isVercel = process.env.VERCEL === "1" || Boolean(vercelEnv);

// The most specific name available: "development", "preview" or "production".
export const environment = vercelEnv ?? nodeEnv;
