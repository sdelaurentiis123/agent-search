// =============================================================================
// Scrapers — the live data behind `search_posts`. One ScrapedPost shape across
// platforms (INV: engagement = interactions, reach = views).
//
//   twitter  -> RapidAPI "twitter-api45" (Top + Latest merged)
//   reddit   -> RapidAPI "reddit3"
//   news     -> Perigon (AI summaries) or NewsAPI fallback
//
// No key for a lane => that lane returns seeded MOCK posts so the demo still
// flows end to end. Every fetch is defensive: a provider hiccup degrades to [].
// =============================================================================
import type { ScrapedPost } from "../store";
import { config } from "../config";
import { mockSearch } from "./seed";

const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function engagementOf(m: { likes?: number; replies?: number; reposts?: number; quotes?: number }) {
  return num(m.likes) + num(m.replies) + num(m.reposts) + num(m.quotes);
}

async function getJson(url: string, headers: Record<string, string>): Promise<any> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

// ---- Twitter / X (RapidAPI twitter-api45) -----------------------------------
async function searchTwitter(query: string, limit: number): Promise<ScrapedPost[]> {
  if (!config.rapidApiKey) return mockSearch(query, "twitter", limit).map(mockToScraped);
  const headers = { "x-rapidapi-key": config.rapidApiKey, "x-rapidapi-host": "twitter-api45.p.rapidapi.com" };
  const out: ScrapedPost[] = [];
  for (const type of ["Top", "Latest"]) {
    try {
      const url = `https://twitter-api45.p.rapidapi.com/search.php?query=${encodeURIComponent(query)}&search_type=${type}`;
      const data = await getJson(url, headers);
      const tweets: any[] = data?.timeline || data?.tweets || [];
      for (const t of tweets) {
        const metrics = {
          views: num(t.views),
          likes: num(t.favorites ?? t.likes),
          replies: num(t.replies),
          reposts: num(t.retweets ?? t.reposts),
          quotes: num(t.quotes),
        };
        out.push({
          platform: "twitter",
          platform_post_id: String(t.tweet_id ?? t.id ?? ""),
          author_account_id: String(t.user_id ?? t.author?.rest_id ?? t.screen_name ?? ""),
          author_handle: t.screen_name ?? t.author?.screen_name ?? null,
          author_followers: num(t.user_info?.followers_count ?? t.author?.followers_count) || null,
          body: t.text ?? t.full_text ?? null,
          url: t.screen_name && (t.tweet_id ?? t.id) ? `https://x.com/${t.screen_name}/status/${t.tweet_id ?? t.id}` : null,
          posted_at: t.created_at ? new Date(t.created_at).toISOString() : null,
          engagement: engagementOf(metrics),
          reach: metrics.views,
          metrics,
        });
      }
    } catch (e) {
      console.warn(`[scrapers] twitter ${type} failed:`, (e as Error).message);
    }
  }
  return dedupe(out).slice(0, limit);
}

// ---- Reddit (RapidAPI reddit3) ----------------------------------------------
async function searchReddit(query: string, limit: number): Promise<ScrapedPost[]> {
  if (!config.rapidApiKey) return mockSearch(query, "reddit", limit).map(mockToScraped);
  const headers = { "x-rapidapi-key": config.rapidApiKey, "x-rapidapi-host": "reddit3.p.rapidapi.com" };
  try {
    const url = `https://reddit3.p.rapidapi.com/v1/reddit/search?query=${encodeURIComponent(query)}&sort=RELEVANCE&time=week&nsfw=0`;
    const data = await getJson(url, headers);
    const posts: any[] = data?.body || data?.data || [];
    return posts
      .map((p: any) => {
        const metrics = { likes: num(p.score ?? p.ups), replies: num(p.num_comments), reposts: 0, quotes: 0, views: 0 };
        return {
          platform: "reddit",
          platform_post_id: String(p.id ?? p.name ?? ""),
          author_account_id: p.author ? `u/${p.author}` : null,
          author_handle: p.subreddit ? `r/${p.subreddit}` : p.author ?? null,
          author_followers: null,
          body: [p.title, p.selftext].filter(Boolean).join(" — ") || null,
          url: p.permalink ? `https://reddit.com${p.permalink}` : p.url ?? null,
          posted_at: p.created_utc ? new Date(num(p.created_utc) * 1000).toISOString() : null,
          engagement: engagementOf(metrics),
          reach: 0,
          metrics,
        } as ScrapedPost;
      })
      .slice(0, limit);
  } catch (e) {
    console.warn("[scrapers] reddit failed:", (e as Error).message);
    return [];
  }
}

// ---- News (Perigon -> NewsAPI fallback) -------------------------------------
async function searchNews(query: string, limit: number): Promise<ScrapedPost[]> {
  if (config.perigonKey) {
    try {
      const url = `https://api.goperigon.com/v1/all?q=${encodeURIComponent(query)}&sortBy=date&size=${limit}&apiKey=${config.perigonKey}`;
      const data = await getJson(url, {});
      return (data?.articles || []).map((a: any) => newsToScraped(a.title, a.summary || a.content, a.url, a.pubDate, a.source?.domain));
    } catch (e) {
      console.warn("[scrapers] perigon failed:", (e as Error).message);
    }
  }
  if (config.newsApiKey) {
    try {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(query)}&sortBy=publishedAt&pageSize=${limit}&apiKey=${config.newsApiKey}`;
      const data = await getJson(url, {});
      return (data?.articles || []).map((a: any) => newsToScraped(a.title, a.description, a.url, a.publishedAt, a.source?.name));
    } catch (e) {
      console.warn("[scrapers] newsapi failed:", (e as Error).message);
    }
  }
  return mockSearch(query, "news", limit).map(mockToScraped);
}

// ---- public entry: route a search to a platform -----------------------------
export async function searchPosts(platform: string, query: string, limit = 20): Promise<ScrapedPost[]> {
  switch (platform) {
    case "twitter":
    case "x":
      return searchTwitter(query, limit);
    case "reddit":
      return searchReddit(query, limit);
    case "news":
      return searchNews(query, limit);
    case "all": {
      const [tw, rd, nw] = await Promise.all([searchTwitter(query, limit), searchReddit(query, Math.ceil(limit / 2)), searchNews(query, Math.ceil(limit / 2))]);
      return [...tw, ...rd, ...nw];
    }
    default:
      return searchTwitter(query, limit);
  }
}

// ---- helpers ----------------------------------------------------------------
function newsToScraped(title: string, body: string, url: string, date: string, source?: string): ScrapedPost {
  return {
    platform: "news",
    platform_post_id: url,
    author_account_id: source ?? null,
    author_handle: source ?? null,
    author_followers: null,
    body: [title, body].filter(Boolean).join(" — "),
    url,
    posted_at: date ? new Date(date).toISOString() : null,
    engagement: 0,
    reach: 0,
    metrics: {},
  };
}
function mockToScraped(m: any): ScrapedPost {
  return {
    platform: m.platform,
    platform_post_id: m.platform_post_id,
    author_account_id: m.author_account_id,
    author_handle: m.author_handle,
    author_followers: m.author_followers || null,
    body: m.body,
    url: m.url,
    posted_at: m.posted_at,
    engagement: engagementOf(m.metrics),
    reach: num(m.metrics.views),
    metrics: m.metrics,
  };
}
function dedupe(posts: ScrapedPost[]): ScrapedPost[] {
  const seen = new Set<string>();
  const out: ScrapedPost[] = [];
  for (const p of posts) {
    const k = `${p.platform}|${p.platform_post_id}`;
    if (seen.has(k) || !p.platform_post_id) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}
