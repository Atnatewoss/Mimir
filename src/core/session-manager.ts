import type { SessionRecord } from "../types/session";
import type { TabId } from "../types/tab";

/**
 * Generic session registry, one per tab.
 *
 * It owns identity, titles and ordering only. Resources (PTYs, buffers) belong
 * to the module that creates the session and are released through `onRemove`.
 */
export interface SessionManagerHooks<T extends SessionRecord> {
  onRemove?: (session: T) => void;
}

export class SessionManager<T extends SessionRecord> {
  private readonly items = new Map<string, T>();
  private activeId: string | null = null;
  private counter = 0;

  constructor(
    private readonly tabId: TabId,
    private readonly hooks: SessionManagerHooks<T> = {},
  ) {}

  nextId(prefix = this.tabId): string {
    this.counter += 1;
    while (this.items.has(`${prefix}-${this.counter}`)) this.counter += 1;
    return `${prefix}-${this.counter}`;
  }

  add(session: T, activate = true): T {
    this.items.set(session.id, session);
    if (activate || this.activeId === null) this.activeId = session.id;
    return session;
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  get active(): T | null {
    return this.activeId ? (this.items.get(this.activeId) ?? null) : null;
  }

  get activeSessionId(): string | null {
    return this.activeId;
  }

  setActive(id: string | null): void {
    if (id === null || this.items.has(id)) this.activeId = id;
  }

  list(): T[] {
    return [...this.items.values()];
  }

  rename(id: string, title: string): void {
    const session = this.items.get(id);
    if (!session) return;
    const trimmed = title.trim();
    if (trimmed.length > 0) session.title = trimmed.slice(0, 80);
  }

  remove(id: string): T | undefined {
    const session = this.items.get(id);
    if (!session) return undefined;
    this.items.delete(id);
    this.hooks.onRemove?.(session);

    if (this.activeId === id) {
      const remaining = [...this.items.keys()];
      this.activeId = remaining[remaining.length - 1] ?? null;
    }
    return session;
  }

  removeAll(): void {
    for (const id of [...this.items.keys()]) this.remove(id);
  }

  get size(): number {
    return this.items.size;
  }
}
