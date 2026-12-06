/**
 * Environment for a child terminal: everything Mimir inherited, with a stable
 * color terminal identity. Integrations that spawn a PTY directly (flix-cli,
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
  delete env.BUN_INSPECT;
  return env;
}
