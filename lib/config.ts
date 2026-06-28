// =============================================================================
// Capability detection. Reads keys from two layers, in order:
//   1. runtime overrides set via the in-app Keys panel (POST /api/keys)
//   2. process.env (.env.local)
// Nothing here throws — a missing key just marks that lane offline (or the demo
// path takes over). Runtime keys live in process memory only (lost on restart);
// for permanence, put them in .env.local.
// =============================================================================

const g = globalThis as any;
const overrides: Record<string, string> = g.__agentsearch_keys__ || (g.__agentsearch_keys__ = {});

function val(k: string): string {
  return (overrides[k] ?? process.env[k] ?? "").trim();
}

// Set/clear runtime key overrides. Empty value clears the override.
export function setRuntimeKeys(keys: Record<string, string>) {
  for (const [k, v] of Object.entries(keys)) {
    if (v && String(v).trim()) overrides[k] = String(v).trim();
    else delete overrides[k];
  }
}

// Read-through config. Every field is a getter so runtime overrides take effect
// immediately, no restart.
export const config = {
  get anthropicKey() { return val("ANTHROPIC_API_KEY"); },
  get model() { return val("AGENT_MODEL") || "claude-sonnet-4-6"; },
  gateModel: "claude-haiku-4-5",

  get databaseUrl() { return val("DATABASE_URL"); },
  get supabaseUrl() { return val("SUPABASE_URL"); },
  get supabaseAnonKey() { return val("SUPABASE_ANON_KEY"); },
  get supabaseServiceKey() { return val("SUPABASE_SERVICE_ROLE_KEY"); },

  get rapidApiKey() { return val("RAPIDAPI_KEY"); },
  get perigonKey() { return val("PERIGON_API_KEY"); },
  get newsApiKey() { return val("NEWSAPI_KEY"); },
  get browserUseKey() { return val("BROWSER_USE_API_KEY"); },
  get geminiKey() { return val("GEMINI_API_KEY"); },
  get surfXProfileId() { return val("SURF_X_PROFILE_ID"); },
  get youtubeKey() { return val("YOUTUBE_API_KEY"); },
  get exaKey() { return val("EXA_API_KEY"); },

  get forceDemo() { return val("AGENTSEARCH_DEMO") === "1"; },
};

// DEMO MODE: no Anthropic key, or explicitly forced.
export function isDemo() {
  return config.forceDemo || !config.anthropicKey;
}

export function usePersistence() {
  return !!config.databaseUrl;
}

export function toolStatus() {
  return {
    search_posts: { twitter: !!config.rapidApiKey, reddit: !!config.rapidApiKey, news: !!(config.perigonKey || config.newsApiKey) },
    surf: !!config.browserUseKey,
    watch_video: !!config.geminiKey,
    get_post_comments: !!config.youtubeKey || !!config.rapidApiKey,
    web_research: !!config.exaKey,
  };
}

export function offlineToolNote(): string {
  if (isDemo()) return "";
  const s = toolStatus();
  // Two kinds of degraded tools:
  //  • SAMPLE: returns clearly-seeded sample data without its key — call it
  //    normally, but tell the user the data is sample, not live.
  //  • OFFLINE: returns nothing without its key — don't call it.
  const live: string[] = [];
  const sample: string[] = [];
  const offline: string[] = [];
  // LIVE — real data, label it as such.
  if (s.search_posts.twitter) live.push("search_posts(twitter/reddit) → LIVE real posts from X/Twitter + Reddit");
  if (s.search_posts.news) live.push("search_posts(news) → LIVE news");
  // SAMPLE — returns clearly-seeded sample data without a key (call, but say it's sample).
  if (!s.search_posts.twitter) sample.push("search_posts(twitter/reddit) → SAMPLE posts (add RAPIDAPI_KEY for live X/Twitter)");
  // OFFLINE — returns nothing / no data without a key. Don't rely on it.
  if (!s.surf) offline.push("surf — OFFLINE (no BROWSER_USE_API_KEY): it returns NO reply-thread data; do not infer reply-thread sentiment from it");
  if (!s.search_posts.news) offline.push("search_posts(news) — set PERIGON_API_KEY or NEWSAPI_KEY");
  if (!s.watch_video) offline.push("watch_video — set GEMINI_API_KEY");
  if (!s.web_research) offline.push("web_research — set EXA_API_KEY");
  const parts: string[] = [];
  if (live.length) parts.push(`LIVE tools (real data — treat results as a live pull, NOT sample):\n- ${live.join("\n- ")}`);
  if (sample.length) parts.push(`SAMPLE-DATA tools (no key — return clearly-seeded sample posts; USE them but tell the investor it's sample data):\n- ${sample.join("\n- ")}`);
  if (offline.length) parts.push(`OFFLINE tools (no data without a key — don't call them and don't fabricate what they'd return):\n- ${offline.join("\n- ")}`);
  return parts.length ? parts.join("\n\n") : "All tools are online.";
}
