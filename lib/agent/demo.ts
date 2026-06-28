// =============================================================================
// Scripted demo run — used when there's no ANTHROPIC_API_KEY. Drives the REAL
// tools (search in mock mode, score, read), fills the post feed, saves a
// scope-appropriate findings report (the Report tab), and streams a short read.
// Scope-aware: companies / deals / gossip / chatter / ask.
// =============================================================================
import type { Entity, ToolContext, TrailEvent, ReportObject, FindingScope } from "../types";
import { getStore } from "../store";
import { HANDLERS } from "./tools";
import { publish } from "../bus";
import { velocityLabel } from "./scoring";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SCOPES: Record<string, { word: string; title: (n: string) => string }> = {
  companies: { word: "companies", title: (n) => `${n}: companies to watch` },
  deals: { word: "deal-flow", title: (n) => `${n}: deal-flow signal` },
  gossip: { word: "gossip", title: (n) => `${n}: gossip & moves` },
  chatter: { word: "chatter", title: (n) => `${n}: the chatter` },
  ask: { word: "signal", title: (n) => `${n}: findings` },
  deal_scan: { word: "companies", title: (n) => `${n}: companies to watch` },
};

export async function runDemo(opts: { entity: Entity; sessionId: string; jobId: string; steer: string; scope?: string }) {
  const store = await getStore();
  const emit = (e: TrailEvent) => publish(opts.jobId, e);
  const tally = { toolCalls: 0, costUsd: 0 };
  const ctx: ToolContext = { store, entity: opts.entity, sessionId: opts.sessionId, jobId: opts.jobId, emit, tally };
  const scopeId = opts.scope && SCOPES[opts.scope] ? opts.scope : "companies";
  const scope = SCOPES[scopeId];

  await store.updateJob(opts.jobId, { status: "running" });
  emit({ type: "status", status: "running" });

  const e = opts.entity;
  const anchor = (e.brief.handles && e.brief.handles[0]) || e.name;

  await say(emit, `On it — ${scope.word} scope. Pulling the latest on ${e.name} from X, then Reddit.`);
  await sleep(300);

  await call(ctx, "search_posts", { platform: "twitter", query: anchor, lane: "direct", limit: 20 });
  await call(ctx, "search_posts", { platform: "reddit", query: e.name, lane: "ambient", limit: 10 });
  await call(ctx, "score_posts", { days: 7 });
  const top: any = await call(ctx, "read_posts", { order: "underplayed", topK: 8 });
  await call(ctx, "surf", { platform: "x", subject: e.name, brief: "read replies for vouching, objections, moves" });

  const posts: any[] = Array.isArray(top) ? top : [];
  const ids = posts.map((p) => p.id);
  await call(ctx, "write_narrative", {
    headline: `${e.name}: ${scope.word} forming`,
    summary: "Practitioner pull climbing toward investor attention.",
    sentiment: "positive",
    velocity: "accelerating",
    platforms: ["twitter", "reddit"],
    evidence_post_ids: ids.slice(0, 3),
  });

  // build a scope-appropriate findings report from the real (mock) posts
  const items = posts.slice(0, 6).map((p) => ({
    headline: scopeHeadline(scopeId, p),
    detail: (p.text || "").slice(0, 180),
    tags: [velocityLabel(p.velocity), `gravity ${p.gravity ?? "-"}`],
    sources: [{ handle: `@${(p.handle || "").replace("@", "")}`, platform: p.platform, url: p.url, metric: `${Math.round((p.reach || 0) / 1000)}K views` }],
  }));
  const ro: ReportObject = {
    scope: (scopeId === "deal_scan" ? "companies" : scopeId) as FindingScope,
    title: scope.title(e.name),
    summary: `Demo run (sample posts). ${items.length} ${scope.word} items found for ${e.name}, ranked by gravity.`,
    items,
  };
  await call(ctx, "save_report", ro);

  await say(
    emit,
    `Done — saved ${items.length} ${scope.word} findings to the Report tab (toggle it against the Feed of all ${posts.length}+ posts on the right). Top signal is ${items[0] ? items[0].sources[0].handle : "the lead post"}. This is the scripted demo on sample data — add your Anthropic + RapidAPI keys (⚙ Keys) and I'll run it live. Want me to widen the search or switch scope?`
  );

  await store.updateJob(opts.jobId, { status: "succeeded", cost_usd: 0, finished_at: new Date().toISOString() });
  emit({ type: "status", status: "succeeded", cost_usd: 0 });
  emit({ type: "done" });
}

function scopeHeadline(scope: string, p: any): string {
  const h = `@${(p.handle || "").replace("@", "")}`;
  const snip = (p.text || "").replace(/\s+/g, " ").split(" ").slice(0, 7).join(" ");
  if (scope === "deals") return `${snip}…`;
  if (scope === "gossip") return `${h}: ${snip}…`;
  if (scope === "chatter") return snip || h;
  return h; // companies: lead with the account/company handle
}

async function call(ctx: ToolContext, tool: string, args: any) {
  ctx.tally.toolCalls++;
  const seq = ctx.tally.toolCalls;
  ctx.emit({ type: "tool_call", seq, tool, args });
  await ctx.store.appendEvent(ctx.jobId, { seq, kind: "tool_call", tool, args });
  let result: any;
  try {
    result = await HANDLERS[tool](args, ctx);
  } catch (e) {
    result = { error: (e as Error).message };
  }
  ctx.emit({ type: "tool_result", seq, tool, summary: demoSummary(tool, result) });
  await ctx.store.appendEvent(ctx.jobId, { seq, kind: "tool_result", tool, result_summary: demoSummary(tool, result) });
  await sleep(230);
  return result;
}

async function say(emit: (e: TrailEvent) => void, text: string) {
  emit({ type: "thought", text: "" });
  const words = text.split(" ");
  for (let i = 0; i < words.length; i++) {
    emit({ type: "token", text: (i ? " " : "") + words[i] });
    await sleep(16);
  }
}

function demoSummary(tool: string, r: any): string {
  if (r?.error) return `error: ${r.error}`;
  if (tool === "search_posts") return `stored ${r.stored}, dropped ${r.dropped} (${r.platform}/${r.lane})`;
  if (tool === "score_posts") return `scored ${r.count}; top gravity ${r.top_gravity?.[0]?.gravity ?? "-"}`;
  if (tool === "read_posts") return `read ${Array.isArray(r) ? r.length : 0} posts`;
  if (tool === "write_narrative") return `narrative "${r.headline}" (${r.sentiment}, ${r.evidence} sources)`;
  if (tool === "surf") return `${r.mode} surf: ${r.sentiment} (${r.findings?.length ?? 0} findings)`;
  if (tool === "save_report") return `report saved · ${r.scope} · ${r.items} items`;
  return "ok";
}
