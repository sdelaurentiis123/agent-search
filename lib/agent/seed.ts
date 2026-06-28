// =============================================================================
// Demo seed data. Used when there's no database (in-memory store) and by the
// mock scrapers when RAPIDAPI_KEY is absent. Everything here is synthetic — it
// exists so Jason can see the whole flow with zero setup and zero accounts.
// =============================================================================
import type { Entity } from "../types";

export const seedEntities: Entity[] = [
  {
    id: "ent_velo",
    slug: "velo",
    name: "Velo",
    display_name: "Velo (dev-tools)",
    type: "startup",
    brief: {
      thesis: "Pre-seed / seed dev-tools. Technical founders, bottoms-up adoption, clear wedge.",
      emphasize: ["paying-customer signal", "founder pedigree", "OSS traction"],
      ignore: ["generic 'AI will change everything' noise"],
      handles: ["@velo_dev", "@paigedraper"],
    },
    created_at: new Date(Date.now() - 86400000 * 6).toISOString(),
  },
  {
    id: "ent_paige",
    slug: "paige-draper",
    name: "Paige Draper",
    display_name: "Paige Draper",
    type: "founder",
    brief: {
      thesis: "Repeat technical founder. Track what she ships and who's vouching for her.",
      emphasize: ["hiring", "launches", "investor reposts"],
      handles: ["@paigedraper"],
    },
    created_at: new Date(Date.now() - 86400000 * 4).toISOString(),
  },
  {
    id: "ent_voice",
    slug: "ai-voice-agents",
    name: "AI voice agents",
    display_name: "AI voice agents (sector)",
    type: "sector",
    brief: {
      thesis: "Where is the wedge defensible? Watch which teams are getting real enterprise pull.",
      emphasize: ["enterprise pilots", "latency/quality breakthroughs", "notable hires"],
    },
    created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
];

type MockPost = {
  platform: string;
  platform_post_id: string;
  author_handle: string;
  author_account_id: string;
  author_followers: number;
  body: string;
  url: string;
  posted_at: string;
  metrics: { views: number; likes: number; replies: number; reposts: number; quotes: number };
};

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

// A pool of synthetic X/Twitter posts keyed loosely by topic. The mock scraper
// matches on the query string; if nothing matches it returns a generic slice.
export const mockPostPool: Record<string, MockPost[]> = {
  velo: [
    {
      platform: "twitter",
      platform_post_id: "1001",
      author_handle: "paigedraper",
      author_account_id: "acc_paige",
      author_followers: 18400,
      body: "We just crossed 2,000 paying teams on Velo. Started this 9 months ago in my apartment. The wedge was always: make the slow thing instant. ud83dudd25",
      url: "https://x.com/paigedraper/status/1001",
      posted_at: hoursAgo(7),
      metrics: { views: 412000, likes: 9100, replies: 340, reposts: 1280, quotes: 210 },
    },
    {
      platform: "twitter",
      platform_post_id: "1002",
      author_handle: "semilshah",
      author_account_id: "acc_semil",
      author_followers: 320000,
      body: "Velo is one of the cleanest bottoms-up dev-tools stories I've seen this year. Watching @paigedraper closely.",
      url: "https://x.com/semilshah/status/1002",
      posted_at: hoursAgo(5),
      metrics: { views: 188000, likes: 2400, replies: 90, reposts: 410, quotes: 120 },
    },
    {
      platform: "twitter",
      platform_post_id: "1003",
      author_handle: "indiehacker_jo",
      author_account_id: "acc_jo",
      author_followers: 5200,
      body: "Switched our whole team to Velo this week. The DX is genuinely a step change. Hard to go back.",
      url: "https://x.com/indiehacker_jo/status/1003",
      posted_at: hoursAgo(11),
      metrics: { views: 41000, likes: 1900, replies: 60, reposts: 88, quotes: 14 },
    },
    {
      platform: "twitter",
      platform_post_id: "1004",
      author_handle: "velo_dev",
      author_account_id: "acc_velo",
      author_followers: 9800,
      body: "Velo v0.9 is out: 3x faster cold starts, a new local cache, and self-host in one command. Changelog in thread ud83euddf5",
      url: "https://x.com/velo_dev/status/1004",
      posted_at: hoursAgo(20),
      metrics: { views: 96000, likes: 3100, replies: 140, reposts: 520, quotes: 60 },
    },
    {
      platform: "reddit",
      platform_post_id: "r2001",
      author_handle: "r/devtools",
      author_account_id: "acc_reddit1",
      author_followers: 0,
      body: "Has anyone benchmarked Velo vs the incumbents? Considering it for a 40-person eng org.",
      url: "https://reddit.com/r/devtools/comments/r2001",
      posted_at: hoursAgo(28),
      metrics: { views: 22000, likes: 240, replies: 110, reposts: 0, quotes: 0 },
    },
  ],
  "paige draper": [
    {
      platform: "twitter",
      platform_post_id: "1001",
      author_handle: "paigedraper",
      author_account_id: "acc_paige",
      author_followers: 18400,
      body: "We just crossed 2,000 paying teams on Velo. Started this 9 months ago in my apartment. The wedge was always: make the slow thing instant. ud83dudd25",
      url: "https://x.com/paigedraper/status/1001",
      posted_at: hoursAgo(7),
      metrics: { views: 412000, likes: 9100, replies: 340, reposts: 1280, quotes: 210 },
    },
    {
      platform: "twitter",
      platform_post_id: "1010",
      author_handle: "paigedraper",
      author_account_id: "acc_paige",
      author_followers: 18400,
      body: "Hiring our first two infra engineers. If you like hard latency problems and small teams, DMs open.",
      url: "https://x.com/paigedraper/status/1010",
      posted_at: hoursAgo(14),
      metrics: { views: 88000, likes: 1500, replies: 220, reposts: 95, quotes: 18 },
    },
    {
      platform: "twitter",
      platform_post_id: "1011",
      author_handle: "garrytan",
      author_account_id: "acc_garry",
      author_followers: 480000,
      body: "Founders like @paigedraper are exactly the profile: technical, fast, obsessed with the user. ",
      url: "https://x.com/garrytan/status/1011",
      posted_at: hoursAgo(9),
      metrics: { views: 240000, likes: 5200, replies: 130, reposts: 700, quotes: 160 },
    },
  ],
  "ai voice agents": [
    {
      platform: "twitter",
      platform_post_id: "2001",
      author_handle: "latentspace_ai",
      author_account_id: "acc_latent",
      author_followers: 92000,
      body: "Voice agents finally crossed the latency threshold where enterprise actually bites. Three teams shipped sub-300ms this month.",
      url: "https://x.com/latentspace_ai/status/2001",
      posted_at: hoursAgo(6),
      metrics: { views: 210000, likes: 4100, replies: 180, reposts: 640, quotes: 90 },
    },
    {
      platform: "twitter",
      platform_post_id: "2002",
      author_handle: "a16z",
      author_account_id: "acc_a16z",
      author_followers: 1100000,
      body: "The defensibility question for voice is data + distribution, not the model. Whoever owns the call surface wins.",
      url: "https://x.com/a16z/status/2002",
      posted_at: hoursAgo(13),
      metrics: { views: 520000, likes: 6800, replies: 410, reposts: 1100, quotes: 320 },
    },
    {
      platform: "twitter",
      platform_post_id: "2003",
      author_handle: "founder_ria",
      author_account_id: "acc_ria",
      author_followers: 7400,
      body: "We just signed our first F500 voice-agent pilot. 14 months of being told this was impossible. quiet build, loud result.",
      url: "https://x.com/founder_ria/status/2003",
      posted_at: hoursAgo(4),
      metrics: { views: 64000, likes: 3300, replies: 70, reposts: 240, quotes: 30 },
    },
  ],
};

export function mockSearch(query: string, platform: string, limit = 20): MockPost[] {
  const q = query.toLowerCase();
  let pool: MockPost[] = [];
  for (const key of Object.keys(mockPostPool)) {
    if (q.includes(key) || key.includes(q)) pool = pool.concat(mockPostPool[key]);
  }
  if (!pool.length) pool = Object.values(mockPostPool).flat();
  if (platform && platform !== "all") pool = pool.filter((p) => p.platform === platform);
  // de-dupe by id, keep first
  const seen = new Set<string>();
  const out: MockPost[] = [];
  for (const p of pool) {
    if (seen.has(p.platform_post_id)) continue;
    seen.add(p.platform_post_id);
    out.push(p);
  }
  return out.slice(0, limit);
}
