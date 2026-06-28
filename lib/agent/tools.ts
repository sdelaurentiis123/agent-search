// =============================================================================
// Tool handlers. Each returns a compact JSON-able result that gets fed back to
// Claude as the tool_result. Handlers emit trail events for the live UI and tend
// to keep their return payloads small (ids + the few fields the model needs).
// =============================================================================
import type { ToolContext, ToolHandler } from "../types";
import { searchPosts } from "./scrapers";
import { surf } from "./surf";
import { config } from "../config";
import { gravityOf, velocityOf, velocityLabel } from "./scoring";

export const HANDLERS: Record<string, ToolHandler> = {
  async search_posts(args, ctx) {
    const platform = args.platform || "twitter";
    const lane = args.lane || "direct";
    const limit = Math.min(args.limit || 20, 40);
    const scraped = await searchPosts(platform, args.query, limit);
    // Relevance gate: keep posts whose body plausibly references the subject.
    const gated = gate(scraped, ctx);
    const stored = await ctx.store.upsertPosts(ctx.entity.id, gated, lane);
    return {
      stored: stored.length,
      dropped: scraped.length - gated.length,
      lane,
      platform,
      top: stored
        .slice()
        .sort((a, b) => (b.gravity ?? 0) - (a.gravity ?? 0))
        .slice(0, 5)
        .map((p) => ({ id: p.id, handle: p.author_handle, gravity: p.gravity, eng: p.engagement, reach: p.reach })),
    };
  },

  async score_posts(args, ctx) {
    const posts = await ctx.store.readPosts(ctx.entity.id, { days: args.days, topK: 100, order: "gravity" });
    const scored = posts.map((p) => ({
      id: p.id,
      handle: p.author_handle,
      gravity: gravityOf(p.engagement, p.reach),
      velocity: velocityOf(p.engagement, p.posted_at ?? null),
      velocity_label: velocityLabel(velocityOf(p.engagement, p.posted_at ?? null)),
      underplayed: p.underplayed ?? null, // >1 = punching above account weight = ALPHA
    }));
    // surface the alpha leaders (underplayed) alongside the heavy ones (gravity)
    const byGravity = [...scored].sort((a, b) => (b.gravity ?? 0) - (a.gravity ?? 0)).slice(0, 8);
    const byUnderplayed = [...scored].filter((p) => (p.underplayed ?? 0) > 1).sort((a, b) => (b.underplayed ?? 0) - (a.underplayed ?? 0)).slice(0, 8);
    return { count: scored.length, top_gravity: byGravity, top_underplayed: byUnderplayed };
  },

  async read_posts(args, ctx) {
    const posts = await ctx.store.readPosts(ctx.entity.id, {
      days: args.days,
      topK: args.topK || 20,
      order: args.order || "gravity",
      lane: args.lane,
    });
    return posts.map((p) => ({
      id: p.id,
      platform: p.platform,
      handle: p.author_handle,
      text: (p.body || "").slice(0, 280),
      url: p.url,
      engagement: p.engagement,
      reach: p.reach,
      gravity: p.gravity,
      velocity: p.velocity,
      velocity_label: velocityLabel(p.velocity),
      underplayed: p.underplayed, // >1 = small account, outsized engagement = alpha
      posted_at: p.posted_at,
    }));
  },

  async write_narrative(args, ctx) {
    const n = await ctx.store.writeNarrative(ctx.entity.id, {
      headline: args.headline,
      summary: args.summary,
      sentiment: args.sentiment,
      share_of_voice: args.share_of_voice,
      velocity: args.velocity,
      platforms: args.platforms,
      evidence_post_ids: args.evidence_post_ids,
    });
    return { id: n.id, headline: n.headline, sentiment: n.sentiment, velocity: n.velocity, confidence: n.confidence, evidence: n.evidence_post_ids.length };
  },

  async read_narratives(_args, ctx) {
    const ns = await ctx.store.readNarratives(ctx.entity.id);
    return ns.map((n) => ({ id: n.id, headline: n.headline, sentiment: n.sentiment, velocity: n.velocity, confidence: n.confidence, last_updated: n.last_updated }));
  },

  async get_account(args, ctx) {
    const existing = await ctx.store.getAccount(args.platform, args.account_id);
    if (existing) return { handle: existing.handle, followers: existing.followers, signals: existing.signals };
    // Best-effort: derive from posts we already have.
    const posts = await ctx.store.readPosts(ctx.entity.id, { topK: 100 });
    const mine = posts.filter((p) => (p.author_handle || "").replace("@", "") === String(args.account_id).replace("@", ""));
    const followers = mine[0] ? undefined : undefined;
    return {
      handle: args.account_id,
      followers,
      posts_seen: mine.length,
      avg_engagement: mine.length ? Math.round(mine.reduce((s, p) => s + p.engagement, 0) / mine.length) : 0,
      note: "profile derived from observed posts; set RAPIDAPI_KEY for live account stats",
    };
  },

  async get_post_comments(args, ctx) {
    if (!config.youtubeKey && !config.rapidApiKey) {
      return { comments: [], note: "comments lane offline (no RAPIDAPI_KEY/YOUTUBE_API_KEY); use surf for X reply threads" };
    }
    // Live comment pulls are platform-specific; kept as a thin stub that the
    // agent can fall back from to surf(). Returns empty rather than fabricating.
    return { comments: [], note: "no live comment provider wired for this platform; prefer surf() for X replies" };
  },

  async surf(args, ctx) {
    const res = await surf({ platform: args.platform || "x", brief: args.brief, subject: args.subject });
    return res;
  },

  async web_research(args, _ctx) {
    if (!config.exaKey) return { results: [], note: "web_research offline (no EXA_API_KEY)" };
    try {
      const r = await fetch("https://api.exa.ai/search", {
        method: "POST",
        headers: { "x-api-key": config.exaKey, "Content-Type": "application/json" },
        body: JSON.stringify({ query: args.query, numResults: 5, type: "neural", contents: { text: { maxCharacters: 600 } } }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await r.json();
      return { results: (data.results || []).map((x: any) => ({ title: x.title, url: x.url, snippet: (x.text || "").slice(0, 400) })) };
    } catch (e) {
      return { results: [], note: `web_research error: ${(e as Error).message}` };
    }
  },

  async update_brief(args, ctx) {
    const e = ctx.entity;
    const brief = { ...e.brief };
    if (args.thesis) brief.thesis = args.thesis;
    if (args.emphasize) brief.emphasize = args.emphasize;
    if (args.ignore) brief.ignore = args.ignore;
    if (args.handles) brief.handles = args.handles;
    await ctx.store.updateEntity(e.id, { brief });
    ctx.entity.brief = brief;
    return { ok: true, brief };
  },

  async save_report(args, ctx) {
    const ro = {
      scope: args.scope || "general",
      title: args.title || `${ctx.entity.name} — findings`,
      summary: args.summary || "",
      items: Array.isArray(args.items) ? args.items.slice(0, 30) : [],
    };
    const report = await ctx.store.createReport(ctx.sessionId, ctx.entity.id, ro);
    ctx.emit({ type: "report", reportId: report.id });
    return { reportId: report.id, scope: ro.scope, items: ro.items.length };
  },
};

// ---- relevance gate ---------------------------------------------------------
// Cheap, conservative: keep posts that reference the subject by name/handle, or
// that are short/ambiguous (fail-open) so we don't silently drop signal. In a
// full build the borderline cases go to a Haiku judge; here we keep it local.
function gate<T extends { body?: string | null; author_handle?: string | null }>(posts: T[], ctx: ToolContext): T[] {
  const e = ctx.entity;
  const needles = [e.name, ...(e.brief.handles || [])]
    .map((s) => s.toLowerCase().replace("@", ""))
    .filter(Boolean);
  // ignore generic words so descriptive sector names ("...companies/startups")
  // don't force-match on filler. The agent's query already targets the subject.
  const STOP = new Set(["companies", "company", "startups", "startup", "the", "and", "for", "up-and-coming", "emerging", "new"]);
  const nameTokens = e.name.toLowerCase().split(/[\s-]+/).filter((t) => t.length > 3 && !STOP.has(t));
  return posts.filter((p) => {
    const hay = `${p.body || ""} ${p.author_handle || ""}`.toLowerCase();
    if (needles.some((n) => hay.includes(n))) return true;
    // lenient: keep if ANY meaningful subject token appears
    if (nameTokens.some((t) => hay.includes(t))) return true;
    // fail-open for very short posts; drop only clearly-unrelated long ones
    return (p.body || "").length < 60;
  });
}
