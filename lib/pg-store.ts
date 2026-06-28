// =============================================================================
// PgStore — the live store. A thin repo over a `pg` Pool against the
// public / corpus / lens schemas (supabase/migrations). Mirrors the worker's
// dual-write: corpus.posts (global node) + corpus.post_observation (append-only)
// + lens.entity_posts (entity scope + relevance + lane).
// =============================================================================
import type { Store, ScrapedPost, ReadPostsOpts } from "./store";
import type { Entity, Session, Job, Post, Account, Narrative, Report, ReportObject, RunEvent, EntityType } from "./types";
import { gravityOf, velocityOf, underplayedOf } from "./agent/scoring";

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "untitled";

export class PgStore implements Store {
  private pool: any;
  constructor(connectionString: string) {
    // require lazily so the dep is only needed in live mode
    const { Pool } = require("pg");
    this.pool = new Pool({
      connectionString,
      max: Number(process.env.CORPUS_POOL_MAX ?? 6),
      ssl: connectionString.includes("localhost") ? false : { rejectUnauthorized: false },
    });
  }
  private async q(text: string, params: any[] = []) {
    const r = await this.pool.query(text, params);
    return r.rows as any[];
  }

  // ---- entities -------------------------------------------------------------
  async listEntities() {
    return (await this.q(`select * from public.entities order by created_at desc`)).map(rowEntity);
  }
  async getEntity(id: string) {
    const r = await this.q(`select * from public.entities where id = $1`, [id]);
    return r[0] ? rowEntity(r[0]) : null;
  }
  async createEntity(input: { name: string; type: EntityType; brief?: Entity["brief"]; display_name?: string }) {
    const slug = slugify(input.name) + "-" + Math.random().toString(36).slice(2, 5);
    const r = await this.q(
      `insert into public.entities (slug, name, display_name, type, brief)
       values ($1,$2,$3,$4,$5) returning *`,
      [slug, input.name, input.display_name ?? input.name, input.type, JSON.stringify(input.brief ?? {})]
    );
    return rowEntity(r[0]);
  }
  async updateEntity(id: string, patch: Partial<Pick<Entity, "name" | "display_name" | "brief">>) {
    const r = await this.q(
      `update public.entities set
         name = coalesce($2, name),
         display_name = coalesce($3, display_name),
         brief = coalesce($4, brief)
       where id = $1 returning *`,
      [id, patch.name ?? null, patch.display_name ?? null, patch.brief ? JSON.stringify(patch.brief) : null]
    );
    return r[0] ? rowEntity(r[0]) : null;
  }
  async deleteEntity(id: string) {
    await this.q(`delete from public.entities where id = $1`, [id]);
  }

  // ---- sessions -------------------------------------------------------------
  async listSessions(entityId: string) {
    return (await this.q(`select * from public.sessions where entity_id=$1 order by created_at desc`, [entityId])).map(rowSession);
  }
  async createSession(entityId: string, title?: string) {
    const r = await this.q(`insert into public.sessions (entity_id, title) values ($1,$2) returning *`, [entityId, title ?? null]);
    return rowSession(r[0]);
  }
  async getSession(id: string) {
    const r = await this.q(`select * from public.sessions where id=$1`, [id]);
    return r[0] ? rowSession(r[0]) : null;
  }
  async renameSession(id: string, title: string) {
    await this.q(`update public.sessions set title=$2 where id=$1`, [id, title]);
  }

  // ---- jobs -----------------------------------------------------------------
  async createJob(input: { sessionId: string; entityId: string; harness: string; steer?: string }) {
    const r = await this.q(
      `insert into public.jobs (session_id, entity_id, harness, steer, status) values ($1,$2,$3,$4,'queued') returning *`,
      [input.sessionId, input.entityId, input.harness, input.steer ?? null]
    );
    return rowJob(r[0]);
  }
  async getJob(id: string) {
    const r = await this.q(`select * from public.jobs where id=$1`, [id]);
    return r[0] ? rowJob(r[0]) : null;
  }
  async updateJob(id: string, patch: Partial<Job>) {
    await this.q(
      `update public.jobs set
         status = coalesce($2, status),
         cost_usd = coalesce($3, cost_usd),
         error = coalesce($4, error),
         finished_at = coalesce($5, finished_at)
       where id=$1`,
      [id, patch.status ?? null, patch.cost_usd ?? null, patch.error ?? null, patch.finished_at ?? null]
    );
  }

  // ---- corpus + lens posts --------------------------------------------------
  async upsertPosts(entityId: string, scraped: ScrapedPost[], lane: "direct" | "orbit" | "ambient") {
    const out: Post[] = [];
    const observedAt = new Date().toISOString();
    for (const sp of scraped) {
      let accountId: string | null = null;
      if (sp.author_account_id) {
        const a = await this.q(
          `insert into corpus.accounts (platform, platform_account_id, handle)
           values ($1,$2,$3)
           on conflict (platform, platform_account_id) do update set handle = excluded.handle
           returning id`,
          [sp.platform, sp.author_account_id, sp.author_handle ?? null]
        );
        accountId = a[0]?.id ?? null;
        if (accountId && sp.author_followers != null) {
          await this.q(
            `insert into corpus.account_observation (account_id, observed_at, followers)
             values ($1,$2,$3) on conflict do nothing`,
            [accountId, observedAt, sp.author_followers]
          );
        }
      }
      const gravity = gravityOf(sp.engagement, sp.reach);
      const velocity = velocityOf(sp.engagement, sp.posted_at ?? null);
      const underplayed = underplayedOf(sp.engagement, sp.author_followers ?? null);
      const p = await this.q(
        `insert into corpus.posts (platform, platform_post_id, author_account_id, author_handle, posted_at, text, url, watch_priority, last_observed_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         on conflict (platform, platform_post_id) do update set
           watch_priority = greatest(coalesce(corpus.posts.watch_priority,0), excluded.watch_priority),
           last_observed_at = excluded.last_observed_at
         returning *`,
        [sp.platform, sp.platform_post_id, accountId, sp.author_handle ?? null, sp.posted_at ?? null, sp.body ?? null, sp.url ?? null, gravity, observedAt]
      );
      const postId = p[0].id as string;
      await this.q(
        `insert into corpus.post_observation (post_id, observed_at, likes, replies, reposts, quotes, views, engagement, reach, gravity, velocity, underplayed, metrics)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict do nothing`,
        [
          postId, observedAt,
          sp.metrics.likes ?? null, sp.metrics.replies ?? null, sp.metrics.reposts ?? null, sp.metrics.quotes ?? null, sp.metrics.views ?? null,
          sp.engagement, sp.reach, gravity, velocity, underplayed, JSON.stringify(sp.metrics),
        ]
      );
      await this.q(
        `insert into lens.entity_posts (entity_id, post_id, relevance, lane)
         values ($1,$2,1,$3)
         on conflict (entity_id, post_id) do update set lane = coalesce(lens.entity_posts.lane, excluded.lane)`,
        [entityId, postId, lane]
      );
      out.push({
        id: postId,
        platform: sp.platform,
        platform_post_id: sp.platform_post_id,
        author_account_id: accountId,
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
      });
    }
    return out;
  }

  async readPosts(entityId: string, opts: ReadPostsOpts = {}) {
    const { days, topK = 30, order = "gravity", lane } = opts;
    const orderSql =
      order === "velocity" ? "o.velocity desc nulls last"
      : order === "engagement" ? "o.engagement desc"
      : order === "recency" ? "cp.posted_at desc nulls last"
      : order === "underplayed" ? "o.underplayed desc nulls last"
      : "o.gravity desc nulls last";
    const rows = await this.q(
      `select cp.*, o.engagement, o.reach, o.gravity, o.velocity, o.underplayed, o.metrics
       from lens.entity_posts ep
       join corpus.posts cp on cp.id = ep.post_id
       join lateral (
         select * from corpus.post_observation po where po.post_id = cp.id order by observed_at desc limit 1
       ) o on true
       where ep.entity_id = $1
         and ($2::text is null or ep.lane = $2)
         and ($3::int is null or cp.posted_at >= now() - ($3 || ' days')::interval)
       order by ${orderSql}
       limit $4`,
      [entityId, lane ?? null, days ?? null, topK]
    );
    return rows.map(rowPost);
  }
  async getPost(_entityId: string, platform: string, platformPostId: string) {
    const rows = await this.q(
      `select cp.*, o.engagement, o.reach, o.gravity, o.velocity, o.underplayed, o.metrics
       from corpus.posts cp
       join lateral (select * from corpus.post_observation po where po.post_id=cp.id order by observed_at desc limit 1) o on true
       where cp.platform=$1 and cp.platform_post_id=$2`,
      [platform, platformPostId]
    );
    return rows[0] ? rowPost(rows[0]) : null;
  }

  // ---- accounts -------------------------------------------------------------
  async upsertAccount(a: Omit<Account, "id"> & { id?: string }) {
    const r = await this.q(
      `insert into corpus.accounts (platform, platform_account_id, handle, display_name)
       values ($1,$2,$3,$4)
       on conflict (platform, platform_account_id) do update set handle=excluded.handle, display_name=excluded.display_name
       returning *`,
      [a.platform, a.platform_account_id, a.handle ?? null, a.display_name ?? null]
    );
    const id = r[0].id as string;
    if (a.followers != null) {
      await this.q(
        `insert into corpus.account_observation (account_id, observed_at, followers, signals)
         values ($1, now(), $2, $3) on conflict do nothing`,
        [id, a.followers, JSON.stringify(a.signals ?? {})]
      );
    }
    return { id, platform: a.platform, platform_account_id: a.platform_account_id, handle: a.handle, display_name: a.display_name, followers: a.followers ?? null, account_age_days: a.account_age_days ?? null, signals: a.signals ?? {} };
  }
  async getAccount(platform: string, platformAccountId: string) {
    const r = await this.q(
      `select a.*, o.followers from corpus.accounts a
       left join lateral (select followers from corpus.account_observation where account_id=a.id order by observed_at desc limit 1) o on true
       where a.platform=$1 and a.platform_account_id=$2`,
      [platform, platformAccountId]
    );
    if (!r[0]) return null;
    return { id: r[0].id, platform: r[0].platform, platform_account_id: r[0].platform_account_id, handle: r[0].handle, display_name: r[0].display_name, followers: r[0].followers ?? null, account_age_days: null, signals: {} };
  }

  // ---- narratives -----------------------------------------------------------
  async writeNarrative(entityId: string, input: Parameters<Store["writeNarrative"]>[1]) {
    const canonical_key = slugify(input.headline);
    const r = await this.q(
      `insert into public.narratives (entity_id, canonical_key, headline, summary, sentiment, share_of_voice, velocity, platforms)
       values ($1,$2,$3,$4,$5,$6,coalesce($7,'steady')::narrative_velocity,$8)
       on conflict (entity_id, canonical_key) do update set
         summary = coalesce(excluded.summary, public.narratives.summary),
         sentiment = coalesce(excluded.sentiment, public.narratives.sentiment),
         share_of_voice = coalesce(excluded.share_of_voice, public.narratives.share_of_voice),
         velocity = excluded.velocity,
         platforms = (select array(select distinct unnest(public.narratives.platforms || excluded.platforms))),
         last_updated = now()
       returning *`,
      [entityId, canonical_key, input.headline, input.summary ?? null, input.sentiment ?? null, input.share_of_voice ?? null, input.velocity ?? null, input.platforms ?? []]
    );
    const narrId = r[0].id as string;
    for (const pid of input.evidence_post_ids ?? []) {
      await this.q(`insert into lens.narrative_posts (narrative_id, post_id) values ($1,$2) on conflict do nothing`, [narrId, pid]);
    }
    await this.q(`insert into public.narrative_history (narrative_id, state) values ($1,$2)`, [
      narrId,
      JSON.stringify({ share_of_voice: input.share_of_voice, sentiment: input.sentiment, velocity: input.velocity }),
    ]);
    return rowNarrative(r[0], input.evidence_post_ids ?? []);
  }
  async readNarratives(entityId: string) {
    const rows = await this.q(`select * from public.narratives where entity_id=$1 order by last_updated desc`, [entityId]);
    const out: Narrative[] = [];
    for (const row of rows) {
      const ev = await this.q(`select post_id from lens.narrative_posts where narrative_id=$1`, [row.id]);
      out.push(rowNarrative(row, ev.map((e) => e.post_id)));
    }
    return out;
  }

  // ---- comments -------------------------------------------------------------
  async upsertComments(entityId: string, postId: string, comments: { handle?: string; body: string; engagement?: number }[]) {
    for (const c of comments) {
      await this.q(`insert into public.comments (entity_id, post_id, handle, body, engagement) values ($1,$2,$3,$4,$5)`, [
        entityId, postId, c.handle ?? null, c.body, c.engagement ?? 0,
      ]);
    }
    return comments.length;
  }

  // ---- reports --------------------------------------------------------------
  async createReport(sessionId: string, entityId: string, ro: ReportObject) {
    const v = await this.q(`select coalesce(max(version),0)+1 as v from public.reports where session_id=$1`, [sessionId]);
    const version = v[0].v as number;
    const r = await this.q(
      `insert into public.reports (session_id, entity_id, version, report_object, headline, status)
       values ($1,$2,$3,$4,$5,'final') returning *`,
      [sessionId, entityId, version, JSON.stringify(ro), ro.title ?? null]
    );
    return rowReport(r[0]);
  }
  async getReport(id: string) {
    const r = await this.q(`select * from public.reports where id=$1`, [id]);
    return r[0] ? rowReport(r[0]) : null;
  }
  async latestReport(sessionId: string) {
    const r = await this.q(`select * from public.reports where session_id=$1 order by version desc limit 1`, [sessionId]);
    return r[0] ? rowReport(r[0]) : null;
  }

  // ---- events ---------------------------------------------------------------
  async appendEvent(jobId: string, e: Omit<RunEvent, "id" | "job_id" | "created_at">) {
    await this.q(
      `insert into public.agent_run_events (job_id, seq, kind, tool, args, result_summary, severity)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [jobId, e.seq, e.kind, e.tool ?? null, e.args ? JSON.stringify(e.args) : null, e.result_summary ?? null, e.severity ?? null]
    );
  }
  async listEvents(jobId: string) {
    const rows = await this.q(`select * from public.agent_run_events where job_id=$1 order by seq`, [jobId]);
    return rows.map((r) => ({ id: r.id, job_id: r.job_id, seq: r.seq, kind: r.kind, tool: r.tool, args: r.args, result_summary: r.result_summary, severity: r.severity, created_at: r.created_at })) as RunEvent[];
  }
}

// ---- row mappers ------------------------------------------------------------
function rowEntity(r: any): Entity {
  return { id: r.id, slug: r.slug, name: r.name, display_name: r.display_name, type: r.type, brief: r.brief ?? {}, created_at: r.created_at };
}
function rowSession(r: any): Session {
  return { id: r.id, entity_id: r.entity_id, title: r.title, status: r.status, created_at: r.created_at };
}
function rowJob(r: any): Job {
  return { id: r.id, session_id: r.session_id, entity_id: r.entity_id, harness: r.harness, steer: r.steer, status: r.status, model: r.model, cost_usd: Number(r.cost_usd), error: r.error, created_at: r.created_at, finished_at: r.finished_at };
}
function rowPost(r: any): Post {
  return {
    id: r.id,
    platform: r.platform,
    platform_post_id: r.platform_post_id,
    author_account_id: r.author_account_id,
    author_handle: r.author_handle,
    body: r.text ?? r.body,
    url: r.url,
    posted_at: r.posted_at,
    engagement: Number(r.engagement ?? 0),
    reach: Number(r.reach ?? 0),
    metrics: r.metrics ?? {},
    gravity: r.gravity != null ? Number(r.gravity) : null,
    velocity: r.velocity != null ? Number(r.velocity) : null,
    underplayed: r.underplayed != null ? Number(r.underplayed) : null,
  };
}
function rowNarrative(r: any, evidence: string[]): Narrative {
  return {
    id: r.id, entity_id: r.entity_id, canonical_key: r.canonical_key, headline: r.headline, summary: r.summary,
    sentiment: r.sentiment, share_of_voice: r.share_of_voice != null ? Number(r.share_of_voice) : null,
    velocity: r.velocity, platforms: r.platforms ?? [], status: r.status, evidence_post_ids: evidence,
    confidence: r.confidence != null ? Number(r.confidence) : null, first_seen: r.first_seen, last_updated: r.last_updated,
  };
}
function rowReport(r: any): Report {
  return { id: r.id, session_id: r.session_id, entity_id: r.entity_id, version: r.version, report_object: r.report_object, headline: r.headline, status: r.status, created_at: r.created_at };
}
