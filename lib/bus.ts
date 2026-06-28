// =============================================================================
// In-process pub/sub for the live agent trail (Server-Sent Events).
// One channel per jobId. Events are buffered so a browser that connects a beat
// late still replays the whole run. This mirrors the worker's `openStream` /
// `publishStream` pattern, collapsed into the single Next process.
// =============================================================================
import type { TrailEvent } from "./types";

type Channel = {
  buffer: TrailEvent[];
  subscribers: Set<(e: TrailEvent) => void>;
  done: boolean;
};

// Survive Next.js hot-reloads / route module re-evaluation by stashing on global.
const g = globalThis as any;
const channels: Map<string, Channel> = g.__agentsearch_bus__ || (g.__agentsearch_bus__ = new Map());

export function openStream(jobId: string) {
  if (!channels.has(jobId)) channels.set(jobId, { buffer: [], subscribers: new Set(), done: false });
}

export function publish(jobId: string, e: TrailEvent) {
  openStream(jobId);
  const ch = channels.get(jobId)!;
  ch.buffer.push(e);
  if (e.type === "done") ch.done = true;
  for (const fn of ch.subscribers) {
    try {
      fn(e);
    } catch {
      /* a dead subscriber shouldn't kill the run */
    }
  }
}

// Returns the backlog immediately, then streams live events. The returned
// unsubscribe fn must be called when the client disconnects.
export function subscribe(jobId: string, fn: (e: TrailEvent) => void): { backlog: TrailEvent[]; unsubscribe: () => void; done: boolean } {
  openStream(jobId);
  const ch = channels.get(jobId)!;
  ch.subscribers.add(fn);
  return {
    backlog: [...ch.buffer],
    done: ch.done,
    unsubscribe: () => ch.subscribers.delete(fn),
  };
}

export function isDone(jobId: string): boolean {
  return channels.get(jobId)?.done ?? false;
}
