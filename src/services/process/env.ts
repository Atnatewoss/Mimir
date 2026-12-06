import { existsSync } from "node:fs";

/** Where the common Linux distributions keep the merged CA bundle. */
const CA_BUNDLES = [
  "/etc/ssl/certs/ca-certificates.crt",
  "/etc/pki/tls/certs/ca-bundle.crt",
  "/etc/ssl/ca-bundle.pem",
];

/**
 * Node trusts the roots compiled into it, not the system store, so packaged
 * Node binaries (the Bitwarden CLI) can reject certificates the system already
 * trusts. Point them at the system bundle unless the user picked one.
 */
export function nodeExtraCaCerts(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  if (source.NODE_EXTRA_CA_CERTS) return {};
  const bundle = CA_BUNDLES.find((path) => existsSync(path));
  return bundle ? { NODE_EXTRA_CA_CERTS: bundle } : {};
}

/**
 * Environment for a child terminal: everything Mimir inherited, with a stable
 * color terminal identity. Integrations that spawn a PTY directly (luffy,
 * lazydocker) need this too; an empty env leaves them without HOME, PATH or
 * TERM, which looks like a hung black pane.
 */
export function childEnvironment(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string") env[key] = value;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.TERM_PROGRAM = "mimir";
  Object.assign(env, nodeExtraCaCerts(source));
  delete env.BUN_INSPECT;
  return env;
}
