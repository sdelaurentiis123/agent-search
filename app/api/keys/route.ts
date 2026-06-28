import { setRuntimeKeys, isDemo, usePersistence, toolStatus } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Accepted keys via the in-app Keys panel. Stored in process memory only.
const ALLOWED = [
  "ANTHROPIC_API_KEY",
  "RAPIDAPI_KEY",
  "PERIGON_API_KEY",
  "NEWSAPI_KEY",
  "BROWSER_USE_API_KEY",
  "SURF_X_PROFILE_ID",
  "GEMINI_API_KEY",
  "YOUTUBE_API_KEY",
  "EXA_API_KEY",
];

// Report which keys are currently present (booleans only — never the values).
export async function GET() {
  return Response.json({ present: presence(), demo: isDemo(), persistence: usePersistence() ? "supabase" : "memory" });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, string> = {};
  for (const k of ALLOWED) if (k in body) patch[k] = String(body[k] ?? "");
  setRuntimeKeys(patch);
  return Response.json({ ok: true, present: presence(), demo: isDemo(), tools: toolStatus() });
}

function presence() {
  const s = toolStatus();
  return {
    ANTHROPIC_API_KEY: !isDemo(),
    RAPIDAPI_KEY: s.search_posts.twitter,
    news: s.search_posts.news,
    BROWSER_USE_API_KEY: s.surf,
    GEMINI_API_KEY: s.watch_video,
    EXA_API_KEY: s.web_research,
  };
}
