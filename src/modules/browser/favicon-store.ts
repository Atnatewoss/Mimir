import { useEffect, useSyncExternalStore } from "react";
import { cachedFavicon, failedRecently, resolveFavicon } from "../../services/browser/favicons";

/**
 * Resolved favicons, keyed by host.
 *
 * The sidebar and the new tab show the same hosts, so one store keeps them from
 * downloading the same icon twice. A cached file is used immediately; anything
 * else is fetched once and then remembered, including the failures.
 */
export interface FaviconEntry {
  state: "loading" | "ready" | "failed";
  path: string | null;
}

class FaviconStore {
  private entries = new Map<string, FaviconEntry>();
  private listeners = new Set<() => void>();
  private snapshot: ReadonlyMap<string, FaviconEntry> = new Map();
  private pending = new Set<string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ReadonlyMap<string, FaviconEntry> => this.snapshot;

  /** Start resolving every host that has no entry yet. */
  ensure(hosts: readonly string[], fallback = true): void {
    // Tests render the real view with the real default bookmark list. Reading
    // the user's cache or the network there would make the suite depend on the
    // machine, so the icons stay unloaded and the neutral marker is drawn.
    if (NETWORK_DISABLED) return;
    let changed = false;
    for (const host of hosts) {
      if (!host || this.entries.has(host) || this.pending.has(host)) continue;
      const cached = cachedFavicon(host);
      if (cached) {
        this.set(host, { state: "ready", path: cached });
        changed = true;
        continue;
      }
      if (failedRecently(host)) {
        this.set(host, { state: "failed", path: null });
        changed = true;
        continue;
      }
      this.entries.set(host, { state: "loading", path: null });
      this.pending.add(host);
      changed = true;
      void resolveFavicon(host, { fallback })
        .then((path) => this.set(host, path ? { state: "ready", path } : { state: "failed", path: null }))
        .catch(() => this.set(host, { state: "failed", path: null }))
        .finally(() => this.pending.delete(host));
    }
    if (changed) this.commit();
  }

  private set(host: string, entry: FaviconEntry): void {
    this.entries.set(host, entry);
    this.commit();
  }

  private commit(): void {
    this.snapshot = new Map(this.entries);
    for (const listener of this.listeners) listener();
  }
}

const NETWORK_DISABLED = process.env.NODE_ENV === "test";

export const favicons = new FaviconStore();

/** Subscribe a view to the store and make sure the hosts are being resolved. */
export function useFavicons(
  hosts: readonly string[],
  fallback = true,
): ReadonlyMap<string, FaviconEntry> {
  const snapshot = useSyncExternalStore(favicons.subscribe, favicons.getSnapshot, favicons.getSnapshot);
  // Resolution starts after the commit; starting it during render would update
  // this component from inside its own render.
  const key = hosts.join("\u0000");
  useEffect(() => {
    favicons.ensure(hosts, fallback);
  }, [key, fallback]);
  return snapshot;
}
