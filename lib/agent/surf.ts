// =============================================================================
// surf — a logged-in, READ-ONLY browser sub-agent for X/Twitter.
//
// Why it exists: the search API can't see reply threads, quote-tweets, or the
// For-You feed. surf opens a real logged-in cloud browser (browser-use), and a
// Claude loop drives it like a human analyst: see -> decide -> read replies ->
// form a read on the actual conversation. Writes (like/follow/post) are blocked.
//
// This is a faithful TS port of "a Python prototype", trimmed
// to the cloud task API so it has no Playwright/CDP dependency. The exact
// browser-use endpoint/shape may need a tweak for your account version — it's
// wrapped so any failure degrades to a mock surf session (demo still flows).
//
// Keys: BROWSER_USE_API_KEY (the browser), SURF_X_PROFILE_ID (a saved logged-in
// X profile — created once, see docs/TOOLS.md), GEMINI_API_KEY (to "watch" video).
// =============================================================================
import { config } from "../config";

export interface SurfFinding {
  point: string;
  evidence: string;
  url?: string;
}
export interface SurfResult {
  mode: "live" | "mock";
  summary: string;
  sentiment: string;
  findings: SurfFinding[];
  note?: string;
}

const BU = "https://api.browser-use.com/api/v1";

export async function surf(opts: { platform: string; brief: string; subject: string }): Promise<SurfResult> {
  if (!config.browserUseKey) return mockSurf(opts);
  try {
    const task = surfTaskPrompt(opts);
    // Kick off a read-only cloud-browser run on the saved logged-in profile.
    const startRes = await fetch(`${BU}/run-task`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.browserUseKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        task,
        ...(config.surfXProfileId ? { profile_id: config.surfXProfileId } : {}),
        llm_model: "claude-sonnet-4-6",
        allowed_domains: opts.platform === "x" || opts.platform === "twitter" ? ["x.com", "twitter.com"] : undefined,
        max_steps: 22,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!startRes.ok) throw new Error(`run-task ${startRes.status}`);
    const { id } = await startRes.json();
    // Poll for completion (cap ~3 min).
    for (let i = 0; i < 36; i++) {
      await sleep(5000);
      const st = await fetch(`${BU}/task/${id}`, { headers: { Authorization: `Bearer ${config.browserUseKey}` } });
      if (!st.ok) continue;
      const data = await st.json();
      if (data.status === "finished" || data.status === "completed") {
        return parseSurfOutput(data.output ?? data.result ?? "");
      }
      if (data.status === "failed" || data.status === "stopped") throw new Error(`task ${data.status}`);
    }
    throw new Error("surf timed out");
  } catch (e) {
    const m = mockSurf(opts);
    m.note = `live surf unavailable (${(e as Error).message}); returned a mock session. See docs/TOOLS.md to wire browser-use.`;
    return m;
  }
}

function surfTaskPrompt({ platform, brief, subject }: { platform: string; brief: string; subject: string }) {
  const site = platform === "x" || platform === "twitter" ? "X (Twitter)" : platform;
  return [
    `You are AgentSearch's surf agent, LOGGED IN to ${site} in a real browser you control.`,
    `You are researching deal-flow signal on: ${subject}.`,
    `Brief: ${brief}`,
    ``,
    `Behave like a curious VC analyst. ALWAYS look at the screen first, then decide.`,
    `Search the subject, open the most-engaged posts, and READ THE REPLIES and quote-tweets`,
    `— that's where the real read on a founder/startup lives. Note who is vouching (investors,`,
    `operators), any funding/hiring/launch claims, and the overall tone.`,
    ``,
    `RULES: READ ONLY. Never like, follow, comment, post, repost, or DM. Throttle to a human pace.`,
    `Return a JSON object: { "summary": "...", "sentiment": "positive|negative|neutral|mixed",`,
    `"findings": [ { "point": "...", "evidence": "...", "url": "..." } ] }`,
  ].join("\n");
}

function parseSurfOutput(output: string): SurfResult {
  try {
    const m = typeof output === "string" ? output.match(/\{[\s\S]*\}/) : null;
    const obj = m ? JSON.parse(m[0]) : typeof output === "object" ? (output as any) : null;
    if (obj && obj.summary) {
      return { mode: "live", summary: obj.summary, sentiment: obj.sentiment ?? "mixed", findings: obj.findings ?? [] };
    }
  } catch {
    /* fall through */
  }
  return { mode: "live", summary: String(output).slice(0, 600), sentiment: "mixed", findings: [] };
}

function mockSurf({ subject }: { subject: string }): SurfResult {
  // IMPORTANT: no fabricated quotes. Without a real browser we cannot read the
  // reply threads, so we return NO findings and say so plainly — the agent must
  // not invent vouching/objections it didn't observe.
  return {
    mode: "mock",
    summary: `surf is OFFLINE (no BROWSER_USE_API_KEY), so I could not open a real browser to read ${subject}'s reply threads / quote-tweets. No reply-thread data was observed. To enable it, add BROWSER_USE_API_KEY (+ SURF_X_PROFILE_ID). Do not infer reply-thread sentiment — base your read only on the posts already pulled.`,
    sentiment: "unknown",
    findings: [],
    note: "surf offline — no data observed (do not fabricate reply-thread content).",
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
