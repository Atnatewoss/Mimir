import type { TabId } from "./tab";

/**
 * A session is one instance/context inside a tab. Tabs outlive sessions;
 * switching tabs must never tear a session down.
 */
export interface SessionRecord {
  readonly id: string;
  readonly tabId: TabId;
  title: string;
  readonly createdAt: number;
}

export type SessionActivity = "idle" | "running" | "exited";
