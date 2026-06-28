// =============================================================================
// Harnesses = the scopes. Each is a lens the agent runs the same machinery
// through: tool allowlist + budget + a focused steer. The four finders pull
// posts and call save_report with their findings; Ask is free-form chat.
// =============================================================================
import type { Harness } from "../types";
import { config } from "../config";

const FINDER = [
  "search_posts",
  "score_posts",
  "read_posts",
  "write_narrative",
  "read_narratives",
  "get_account",
  "get_post_comments",
  "surf",
  "web_research",
  "update_brief",
  "save_report",
];
const ASK = ["read_posts", "read_narratives", "get_account", "get_post_comments", "surf", "web_research", "score_posts", "search_posts", "save_report"];

// Kept tight on tool calls so the wrap-up (which forces save_report) fires before
// the agent spends the whole run searching. ~14 calls = a few searches + drills.
const budget = { maxToolCalls: 14, maxUsd: 3, maxWallClockMs: 8 * 60_000 };

export const HARNESSES: Record<string, Harness> = {
  // ---- the four finders -----------------------------------------------------
  companies: {
    id: "companies",
    label: "Companies",
    model: config.model,
    tools: FINDER,
    budget,
    requiredSections: [],
    prompt:
      "SCOPE = COMPANY FINDING, ALPHA MODE. Find the UP-AND-COMING, non-obvious companies/startups — the ones not already on every VC's radar. Search the subject AND the emerging edge (stealth / just launched / building / raising / new names you spot). Use score_posts and read_posts ordered by UNDERPLAYED and VELOCITY (small accounts + outsized engagement = where early companies surface); use gravity only to know which names are already consensus so you can SKIP them. Drill promising accounts (get_account / surf the replies) to find the next-less-obvious name. Then save_report(scope='companies') with one item per company, LEADING with the least-obvious finds: headline = company name, detail = what they do + why it's alpha (small account / fast velocity / vouched by an operator) + how strong, tags = [stage/sub-sector], sources = posts. Demote household names to the bottom as context. Then a 2–3 sentence read in chat.",
  },
  deals: {
    id: "deals",
    label: "Deals",
    model: config.model,
    tools: FINDER,
    budget,
    requiredSections: [],
    prompt:
      "SCOPE = DEAL-FLOW, ALPHA MODE. Hunt for EARLY, non-obvious deal signal: pre-seed/seed raises, 'we raised', stealth rounds closing, new micro-funds, acqui-hires, term-sheet chatter — prioritize the rounds nobody's covering over the splashy mega-rounds. Search round/funding language + the emerging edge. Read by underplayed/velocity. Then save_report(scope='deals') with one item per deal, leading with the earliest/least-covered: headline = company + round/stage, detail = amount / investors / what's known + why it's worth a look early, tags = [stage], sources = posts. Flag rumor vs confirmed. Then a 2–3 sentence read in chat.",
  },
  gossip: {
    id: "gossip",
    label: "Gossip",
    model: config.model,
    tools: FINDER,
    budget,
    requiredSections: [],
    prompt:
      "SCOPE = GOSSIP, ALPHA MODE. Find the human alpha: stealth founders, who's quietly leaving Big Co to build, who's hiring a suspicious first team, who credible operators are vouching for, beefs and 'heard that…'. The signal you want is the move nobody's reported yet. Search names + departure/launch/stealth language and READ THE REPLIES (surf if available). Then save_report(scope='gossip') with one item per piece: headline = the rumor in a line, detail = who/what/why it matters + credibility, tags = [confirmed|rumor], sources = posts. Be clear about confidence. Then a 2–3 sentence read in chat.",
  },
  chatter: {
    id: "chatter",
    label: "Chatter",
    model: config.model,
    tools: FINDER,
    budget,
    requiredSections: [],
    prompt:
      "SCOPE = CHATTER, ALPHA MODE. Map the conversation but hunt for the EMERGING themes — what's starting to accelerate from a low base, not the played-out consensus narrative. Search broad, score, and read by VELOCITY and underplayed. Then save_report(scope='chatter') with one item per theme, leading with the rising/early ones: headline = the theme, detail = what's being said + who's early on it + sentiment + is it accelerating, tags = [accelerating|steady|fading], sources = representative posts (prefer underplayed ones). Then a 2–3 sentence read in chat.",
  },

  // ---- free-form chat -------------------------------------------------------
  ask: {
    id: "ask",
    label: "Ask",
    model: config.model,
    tools: ASK,
    budget: { maxToolCalls: 16, maxUsd: 2, maxWallClockMs: 4 * 60_000 },
    requiredSections: [],
    prompt:
      "Free-form. Answer the operator's question directly. Prefer the posts already pulled (read_posts / read_narratives); only search_posts if it genuinely needs fresh data. Drill (get_account / surf) when it helps. Keep it short and concrete, naming handles. Only call save_report if they explicitly ask for a saved report.",
  },

  // back-compat alias for the old default
  deal_scan: {
    id: "deal_scan",
    label: "Companies",
    model: config.model,
    tools: FINDER,
    budget,
    requiredSections: [],
    prompt:
      "SCOPE = COMPANY FINDING. Identify the up-and-coming companies/startups in this space, then call save_report(scope='companies') with one item per company (headline, detail, tags, sources) and give a short read in chat.",
  },
};

export function getHarness(id: string): Harness {
  return HARNESSES[id] || HARNESSES.companies;
}
