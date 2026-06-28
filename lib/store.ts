// =============================================================================
// Store — the data layer the agent's tools and the API routes talk to.
//
// Two implementations behind one interface:
//   • MemoryStore  — zero-dependency, seeded. Used when there's no DATABASE_URL.
//                    This is what powers the no-account demo.
//   • PgStore      — a thin repo over a `pg` Pool against the public/corpus/lens
//                    schemas (supabase/migrations). Used when DATABASE_URL is set.
//
// The three-layer model is preserved: corpus posts are GLOBAL nodes, lens links
// scope them to an entity with a relevance verdict + lane, narratives merge by
// canonical key, reports are versioned.
// =============================================================================
import type { Entity, Session, Job, Post, Account, Narrative, Report, ReportObject, RunEvent, EntityType } from "./types";
import { config, usePersistence } from "./config";
import { gravityOf, velocityOf, underplayedOf, velocityLabel } from "./agent/scoring";
import { seedEntities } from "./agent/seed";

export interface ScrapedPost {
  platform: string;
  platform_post_id: string;
  author_account_id?: string | null;
  author_handle?: string | null;
  author_followers?: number | null;
  body?: string | null;
  url?: string | null;
  posted_at?: string | null;
  engagement: number;
  reach: number;
  metrics: Record<string, number>;
}

export interface ReadPostsOpts {
  days?: number;
  topK?: number;
  // "underplayed" = engagement vs. the author's follower base — the ALPHA sort:
  // small accounts punching above their weight, where non-obvious signal lives.
  order?: "gravity" | "velocity" | "engagement" | "recency" | "underplayed";
  lane?: "direct" | "orbit" | "ambient";
}

export interface Store {
  // entities
  listEntities(): Promise<Entity[]>;
  getEntity(id: string): Promise<Entity | null>;
  createEntity(input: { name: string; type: EntityType; brief?: Entity["brief"]; display_name?: string }): Promise<Entity>;
  updateEntity(id: string, patch: Partial<Pick<Entity, "name" | "display_name" | "brief">>): Promise<Entity | null>;
  deleteEntity(id: string): Promise<void>;

  // sessions
  listSessions(entityId: string): Promise<Session[]>;
  createSession(entityId: string, title?: string): Promise<Session>;
  getSession(id: string): Promise<Session | null>;
  renameSession(id: string, title: string): Promise<void>;

  // jobs
  createJob(input: { sessionId: string; entityId: string; harness: string; steer?: string }): Promise<Job>;
  getJob(id: string): Promise<Job | null>;
  updateJob(id: string, patch: Partial<Job>): Promise<void>;

  // corpus + lens posts
  upsertPosts(entityId: string, posts: ScrapedPost[], lane: "direct" | "orbit" | "ambient"): Promise<Post[]>;
  readPosts(entityId: string, opts?: ReadPostsOpts): Promise<Post[]>;
  getPost(entityId: string, platform: string, platformPostId: string): Promise<Post | null>;

  // accounts
  upsertAccount(a: Omit<Account, "id"> & { id?: string }): Promise<Account>;
  getAccount(platform: string, platformAccountId: string): Promise<Account | null>;

  // narratives (merge by canonical key)
  writeNarrative(
    entityId: string,
    input: {
      headline: string;
      summary?: string;
      sentiment?: Narrative["sentiment"];
      share_of_voice?: number;
      velocity?: Narrative["velocity"];
      platforms?: string[];
      evidence_post_ids?: string[];
    }
  ): Promise<Narrative>;
  readNarratives(entityId: string): Promise<Narrative[]>;

  // comments (drill)
  upsertComments(entityId: string, postId: string, comments: { handle?: string; body: string; engagement?: number }[]): Promise<number>;

  // reports
  createReport(sessionId: string, entityId: string, ro: ReportObject): Promise<Report>;
  getReport(id: string): Promise<Report | null>;
  latestReport(sessionId: string): Promise<Report | null>;

  // events (trail)
  appendEvent(jobId: string, e: Omit<RunEvent, "id" | "job_id" | "created_at">): Promise<void>;
  listEvents(jobId: string): Promise<RunEvent[]>;
}

const uid = (p: string) => `${p}_${(globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 12)}`;
const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "untitled";

// -----------------------------------------------------------------------------
// MemoryStore
// -----------------------------------------------------------------------------
class MemoryStore implements Store {
  private entities = new Map<string, Entity>();
  private sessions = new Map<string, Session>();
  private jobs = new Map<string, Job>();
  private posts = new Map<string, Post>(); // key: postId
  private links = new Map<string, { entity_id: string; post_id: string; relevance: number; lane: string }>(); // key: entity|post
  private accounts = new Map<string, Account>(); // key: platform|accountId
  private narratives = new Map<string, Narrative>();
  private comments: { entity_id: string; post_id: string; handle?: string; body: string; engagement: number }[] = [];
  private reports = new Map<string, Report>();
  private events = new Map<string, RunEvent[]>(); // key: jobId

  constructor(seed = true) {
    if (seed) for (const e of seedEntities) this.entities.set(e.id, { ...e });
  }

  async listEntities() {
    return [...this.entities.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async getEntity(id: string) {
    return this.entities.get(id) ?? null;
  }
  async createEntity(input: { name: string; type: EntityType; brief?: Entity["brief"]; display_name?: string }) {
    const e: Entity = {
      id: uid("ent"),
      slug: slugify(input.name) + "-" + Math.random().toString(36).slice(2, 5),
      name: input.name,
      display_name: input.display_name ?? input.name,
      type: input.type,
      brief: input.brief ?? {},
      created_at: new Date().toISOString(),
    };
    this.entities.set(e.id, e);
    return e;
  }
  async updateEntity(id: string, patch: Partial<Pick<Entity, "name" | "display_name" | "brief">>) {
    const e = this.entities.get(id);
    if (!e) return null;
    Object.assign(e, patch);
    return e;
  }
  async deleteEntity(id: string) {
    this.entities.delete(id);
  }

  async listSessions(entityId: string) {
    return [...this.sessions.values()].filter((s) => s.entity_id === entityId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async createSession(entityId: string, title?: string) {
    const s: Session = { id: uid("ses"), entity_id: entityId, title: title ?? null, status: "active", created_at: new Date().toISOString() };
    this.sessions.set(s.id, s);
    return s;
  }
  async getSession(id: string) {
    return this.sessions.get(id) ?? null;
  }
  async renameSession(id: string, title: string) {
    const s = this.sessions.get(id);
    if (s) s.title = title;
  }

  async createJob(input: { sessionId: string; entityId: string; harness: string; steer?: string }) {
    const j: Job = {
      id: uid("job"),
      session_id: input.sessionId,
      entity_id: input.entityId,
      harness: input.harness,
      steer: input.steer ?? null,
      status: "queued",
      cost_usd: 0,
      created_at: new Date().toISOString(),
    };
    this.jobs.set(j.id, j);
    return j;
  }
  async getJob(id: string) {
    return this.jobs.get(id) ?? null;
  }
  async updateJob(id: string, patch: Partial<Job>) {
    const j = this.jobs.get(id);
    if (j) Object.assign(j, patch);
  }

  async upsertPosts(entityId: string, scraped: ScrapedPost[], lane: "direct" | "orbit" | "ambient") {
    const out: Post[] = [];
    for (const sp of scraped) {
      const key = `${sp.platform}|${sp.platform_post_id}`;
      let existing = [...this.posts.values()].find((p) => `${p.platform}|${p.platform_post_id}` === key);
      const gravity = gravityOf(sp.engagement, sp.reach);
      const velocity = velocityOf(sp.engagement, sp.posted_at ?? null);
      const underplayed = underplayedOf(sp.engagement, sp.author_followers ?? null);
      if (!existing) {
        existing = {
          id: uid("post"),
          platform: sp.platform,
          platform_post_id: sp.platform_post_id,
          author_account_id: sp.author_account_id ?? null,
          author_handle: sp.author_handle ?? null,
          body: sp.body ?? null,
          url: sp.url ?? null,
          posted_at: sp.posted_at ?? null,
          engagement: sp.engagement,
          reach: sp.reach,
          metrics: sp.metrics,
          gravity,
          velocity,
          underplayed,
        };
        this.posts.set(existing.id, existing);
      } else {
        // append-only spirit: keep the freshest observation
        existing.engagement = sp.engagement;
        existing.reach = sp.reach;
        existing.metrics = sp.metrics;
        existing.gravity = gravity;
        existing.velocity = velocity;
        existing.underplayed = underplayed;
      }
      const lk = `${entityId}|${existing.id}`;
      if (!this.links.has(lk)) this.links.set(lk, { entity_id: entityId, post_id: existing.id, relevance: 1, lane });
      out.push(existing);
    }
    return out;
  }

  async readPosts(entityId: string, opts: ReadPostsOpts = {}) {
    const { days, topK = 30, order = "gravity", lane } = opts;
    const cutoff = days ? Date.now() - days * 86400000 : 0;
    let posts = [...this.links.values()]
      .filter((l) => l.entity_id === entityId && (!lane || l.lane === lane))
      .map((l) => this.posts.get(l.post_id)!)
      .filter(Boolean)
      .filter((p) => !cutoff || (p.posted_at ? new Date(p.posted_at).getTime() >= cutoff : true));
    const cmp: Record<string, (a: Post, b: Post) => number> = {
      gravity: (a, b) => (b.gravity ?? 0) - (a.gravity ?? 0),
      velocity: (a, b) => (b.velocity ?? 0) - (a.velocity ?? 0),
      engagement: (a, b) => b.engagement - a.engagement,
      recency: (a, b) => (b.posted_at ?? "").localeCompare(a.posted_at ?? ""),
      underplayed: (a, b) => (b.underplayed ?? 0) - (a.underplayed ?? 0),
    };
    posts.sort(cmp[order] || cmp.gravity);
    return posts.slice(0, topK);
  }
  async getPost(entityId: string, platform: string, platformPostId: string) {
    return [...this.posts.values()].find((p) => p.platform === platform && p.platform_post_id === platformPostId) ?? null;
  }

  async upsertAccount(a: Omit<Account, "id"> & { id?: string }) {
    const key = `${a.platform}|${a.platform_account_id}`;
    const existing = this.accounts.get(key);
    const acc: Account = { id: existing?.id ?? uid("acc"), ...a } as Account;
    this.accounts.set(key, acc);
    return acc;
  }
  async getAccount(platform: string, platformAccountId: string) {
    return this.accounts.get(`${platform}|${platformAccountId}`) ?? null;
  }

  async writeNarrative(entityId: string, input: Parameters<Store["writeNarrative"]>[1]) {
    const canonical_key = slugify(input.headline);
    const key = `${entityId}|${canonical_key}`;
    let n = this.narratives.get(key);
    const now = new Date().toISOString();
    if (!n) {
      n = {
        id: uid("narr"),
        entity_id: entityId,
        canonical_key,
        headline: input.headline,
        summary: input.summary ?? null,
        sentiment: input.sentiment ?? null,
        share_of_voice: input.share_of_voice ?? null,
        velocity: input.velocity ?? "steady",
        platforms: input.platforms ?? [],
        status: "active",
        evidence_post_ids: input.evidence_post_ids ?? [],
        confidence: null,
        first_seen: now,
        last_updated: now,
      };
    } else {
      n.summary = input.summary ?? n.summary;
      n.sentiment = input.sentiment ?? n.sentiment;
      n.share_of_voice = input.share_of_voice ?? n.share_of_voice;
      n.velocity = input.velocity ?? n.velocity;
      n.platforms = Array.from(new Set([...(n.platforms || []), ...(input.platforms || [])]));
      n.evidence_post_ids = Array.from(new Set([...(n.evidence_post_ids || []), ...(input.evidence_post_ids || [])]));
      n.last_updated = now;
    }
    // confidence from distinct authors + platform spread
    const evPosts = n.evidence_post_ids.map((id) => this.posts.get(id)).filter(Boolean) as Post[];
    const distinctAuthors = new Set(evPosts.map((p) => p.author_handle)).size;
    const platformSpread = new Set(evPosts.map((p) => p.platform)).size;
    n.confidence = Math.min(1, Math.round((distinctAuthors * 0.15 + platformSpread * 0.2) * 100) / 100);
    this.narratives.set(key, n);
    return n;
  }
  async readNarratives(entityId: string) {
    return [...this.narratives.values()].filter((n) => n.entity_id === entityId).sort((a, b) => b.last_updated.localeCompare(a.last_updated));
  }

  async upsertComments(entityId: string, postId: string, comments: { handle?: string; body: string; engagement?: number }[]) {
    for (const c of comments) this.comments.push({ entity_id: entityId, post_id: postId, handle: c.handle, body: c.body, engagement: c.engagement ?? 0 });
    return comments.length;
  }

  async createReport(sessionId: string, entityId: string, ro: ReportObject) {
    const versions = [...this.reports.values()].filter((r) => r.session_id === sessionId).length;
    const r: Report = {
      id: uid("rep"),
      session_id: sessionId,
      entity_id: entityId,
      version: versions + 1,
      report_object: ro,
      headline: ro.title ?? null,
      status: "final",
      created_at: new Date().toISOString(),
    };
    this.reports.set(r.id, r);
    return r;
  }
  async getReport(id: string) {
    return this.reports.get(id) ?? null;
  }
  async latestReport(sessionId: string) {
    return (
      [...this.reports.values()].filter((r) => r.session_id === sessionId).sort((a, b) => b.version - a.version)[0] ?? null
    );
  }

  async appendEvent(jobId: string, e: Omit<RunEvent, "id" | "job_id" | "created_at">) {
    const arr = this.events.get(jobId) || [];
    arr.push({ id: uid("evt"), job_id: jobId, created_at: new Date().toISOString(), ...e });
    this.events.set(jobId, arr);
  }
  async listEvents(jobId: string) {
    return (this.events.get(jobId) || []).sort((a, b) => a.seq - b.seq);
  }
}

// -----------------------------------------------------------------------------
// Store singleton. MemoryStore is a process-global so data survives hot reloads.
// PgStore is lazy-loaded only when DATABASE_URL is present.
// -----------------------------------------------------------------------------
const g = globalThis as any;

export async function getStore(): Promise<Store> {
  if (g.__agentsearch_store__) return g.__agentsearch_store__;
  if (usePersistence()) {
    try {
      const { PgStore } = await import("./pg-store");
      g.__agentsearch_store__ = new PgStore(config.databaseUrl);
      return g.__agentsearch_store__;
    } catch (err) {
      console.warn("[agentsearch] DATABASE_URL set but pg store failed to init, falling back to memory:", err);
    }
  }
  g.__agentsearch_store__ = new MemoryStore(true);
  return g.__agentsearch_store__;
}

export { MemoryStore };
