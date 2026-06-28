// =============================================================================
// AgentSearch — shared contracts
// Ported (rewritten) from the agent harness: entities, the corpus/lens post
// model, narratives, the versioned report object, the live agent-run trail, and
// the harness/tool/budget contracts. Repurposed for VC deal-flow on X/Twitter.
// =============================================================================

export type EntityType = "startup" | "founder" | "investor" | "sector" | "fund";

export interface Entity {
  id: string;
  slug: string;
  name: string; // canonical search term — "@levelsio", "Cursor", "AI agents"
  display_name?: string | null;
  type: EntityType;
  // Persistent operator framing: who/what this is NOW, what to emphasize/ignore,
  // the thesis lens to read signal through.
  brief: {
    thesis?: string; // "pre-seed dev-tools; technical founders; bottoms-up"
    emphasize?: string[];
    ignore?: string[];
    handles?: string[]; // known X handles to anchor queries
  };
  created_at: string;
}

export interface Session {
  id: string;
  entity_id: string;
  title?: string | null;
  status: "active" | "archived";
  created_at: string;
}

export type JobStatus = "queued" | "running" | "succeeded" | "partial" | "failed";

export interface Job {
  id: string;
  session_id: string;
  entity_id: string;
  harness: string; // deal_scan | question | drill | re_steer
  steer?: string | null;
  status: JobStatus;
  model?: string | null;
  cost_usd: number;
  error?: string | null;
  created_at: string;
  finished_at?: string | null;
}

// ---- Corpus: global facts (one node per platform post, append-only obs) ------
export interface Post {
  id: string;
  platform: string; // twitter | reddit | news | youtube
  platform_post_id: string;
  author_account_id?: string | null;
  author_handle?: string | null;
  body?: string | null;
  url?: string | null;
  posted_at?: string | null;
  // Latest observation, denormalized for convenience:
  engagement: number; // interactions: likes + replies + reposts + quotes
  reach: number; // views
  metrics: { views?: number; likes?: number; replies?: number; reposts?: number; quotes?: number };
  // Derived (deterministic) signals:
  gravity?: number | null;
  velocity?: number | null;
  underplayed?: number | null;
}

export interface Account {
  id: string;
  platform: string;
  platform_account_id: string;
  handle?: string | null;
  display_name?: string | null;
  followers?: number | null;
  account_age_days?: number | null;
  signals: Record<string, unknown>; // { likely_bot, cluster, ... }
}

// ---- Lens: entity-scoped opinion --------------------------------------------
// which corpus posts belong to this entity + the relevance-gate verdict + lane.
export interface EntityPostLink {
  entity_id: string;
  post_id: string;
  relevance: number; // 0..1, the gate verdict (persisted so reads never see noise)
  lane: "direct" | "orbit" | "ambient";
}

export type Sentiment = "positive" | "negative" | "neutral" | "mixed";

export interface Narrative {
  id: string;
  entity_id: string;
  canonical_key: string; // slug of headline — the merge key
  headline: string;
  summary?: string | null;
  sentiment?: Sentiment | null;
  share_of_voice?: number | null;
  velocity: "accelerating" | "steady" | "fading";
  platforms: string[];
  status: "active" | "fading" | "archived";
  evidence_post_ids: string[];
  confidence?: number | null; // 0..1 from distinct authors + platform spread
  first_seen: string;
  last_updated: string;
}

// ---- The live trail (SSE) ----------------------------------------------------
export type TrailEvent =
  | { type: "token"; text: string }
  | { type: "thought"; text: string }
  | { type: "tool_call"; seq: number; tool: string; args: any; label?: string }
  | { type: "tool_result"; seq: number; tool: string; summary: string; severity?: "info" | "warning" | "danger" }
  | { type: "finding"; text: string }
  | { type: "report"; reportId: string }
  | { type: "status"; status: JobStatus; cost_usd?: number; error?: string }
  | { type: "done"; reportId?: string };

// ---- The report object (what save_report emits) ------------------------------
// Deliberately simple: a scope + a flat list of findings, each backed by real
// posts. No so-whats, no PDF blocks — just a clean, scrollable findings list the
// viewer can toggle to (the other tab is the raw post feed). One shape works for
// all four scopes (companies / deals / gossip / chatter).
export type FindingScope = "companies" | "deals" | "gossip" | "chatter" | "general";

export interface FindingItem {
  headline: string; // company name · the deal · the rumor · the theme
  detail: string; // what it is / why it matters, in a sentence or two
  tags?: string[]; // e.g. ["seed", "photonics"] or ["accelerating"]
  sources: { handle: string; platform?: string; url?: string; metric?: string }[];
}

export interface ReportObject {
  scope: FindingScope;
  title: string;
  summary?: string; // 1–2 sentence top-line
  items: FindingItem[];
}

export interface Report {
  id: string;
  session_id: string;
  entity_id: string;
  version: number;
  report_object: ReportObject;
  headline?: string | null;
  status: "draft" | "final";
  created_at: string;
}

export interface RunEvent {
  id: string;
  job_id: string;
  seq: number;
  kind: "tool_call" | "tool_result" | "thought" | "finding" | "finalize";
  tool?: string | null;
  args?: any;
  result_summary?: string | null;
  severity?: "info" | "warning" | "danger" | null;
  created_at: string;
}

// ---- Harness / tool / budget (the agent contract) ---------------------------
export interface BudgetLimits {
  maxToolCalls: number;
  maxUsd: number;
  maxWallClockMs: number;
}

export interface Harness {
  id: string;
  label: string;
  model: string;
  tools: string[]; // allowlist of tool names this harness may call
  budget: BudgetLimits;
  requiredSections: string[];
  prompt: string; // the steer/method appended to the system prompt
}

// The handle a tool gets: the store, the entity in scope, and a way to emit
// trail events back to the SSE bus.
export interface ToolContext {
  store: import("./store").Store;
  entity: Entity;
  sessionId: string;
  jobId: string;
  emit: (e: TrailEvent) => void;
  // running tallies the loop enforces budget against:
  tally: { toolCalls: number; costUsd: number };
}

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: Record<string, any>;
}

export type ToolHandler = (args: any, ctx: ToolContext) => Promise<any>;
