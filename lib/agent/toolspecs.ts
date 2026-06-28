// =============================================================================
// Tool specs — the JSON schemas handed to Claude. The harness picks an allowlist
// subset (see harnesses.ts). Handlers live in tools.ts.
// =============================================================================
import type { ToolSpec } from "../types";

export const TOOL_SPECS: Record<string, ToolSpec> = {
  search_posts: {
    name: "search_posts",
    description:
      "Search a platform and store the results as corpus posts linked to this entity. Use subject-anchored queries (exact name, @handle, sharp thesis keyword). platform: twitter | reddit | news | all. lane: direct (name match) | orbit (subject's own/adjacent activity) | ambient (thesis context).",
    input_schema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: ["twitter", "reddit", "news", "all"] },
        query: { type: "string", description: "subject-anchored search query" },
        limit: { type: "number", description: "max posts (default 20)" },
        lane: { type: "string", enum: ["direct", "orbit", "ambient"], description: "discovery lane (default direct)" },
      },
      required: ["platform", "query"],
    },
  },
  score_posts: {
    name: "score_posts",
    description:
      "Recompute importance signals over this entity's posts. Returns BOTH top_gravity (the heaviest/loudest — often the obvious names) AND top_underplayed (small accounts punching above their follower weight — where ALPHA lives). For finding up-and-coming signal, lean on top_underplayed. Call after search_posts.",
    input_schema: {
      type: "object",
      properties: { days: { type: "number", description: "recency window; match the study window" } },
    },
  },
  read_posts: {
    name: "read_posts",
    description:
      "Read this entity's relevance-clean posts, ranked. order: underplayed (ALPHA — small accounts, outsized engagement, non-obvious signal) | velocity (accelerating) | gravity (heaviest, often consensus) | engagement | recency. For digging up up-and-coming names, read by underplayed and velocity, not gravity.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number" },
        topK: { type: "number", description: "default 20" },
        order: { type: "string", enum: ["underplayed", "velocity", "gravity", "engagement", "recency"] },
        lane: { type: "string", enum: ["direct", "orbit", "ambient"] },
      },
    },
  },
  write_narrative: {
    name: "write_narrative",
    description:
      "Write a canonical deal-flow narrative (merges into an existing one by headline). Pass evidence_post_ids (the 'id' values from read_posts) to link the posts backing it. Sign with sentiment + velocity.",
    input_schema: {
      type: "object",
      properties: {
        headline: { type: "string" },
        summary: { type: "string" },
        sentiment: { type: "string", enum: ["positive", "negative", "neutral", "mixed"] },
        share_of_voice: { type: "number", description: "0..1 rough share of the conversation" },
        velocity: { type: "string", enum: ["accelerating", "steady", "fading"] },
        platforms: { type: "array", items: { type: "string" } },
        evidence_post_ids: { type: "array", items: { type: "string" } },
      },
      required: ["headline"],
    },
  },
  read_narratives: {
    name: "read_narratives",
    description: "Read this entity's existing narratives (history) so you build on prior runs instead of starting over.",
    input_schema: { type: "object", properties: {} },
  },
  get_account: {
    name: "get_account",
    description: "Profile an account: followers, signals (real operator vs bot vs influencer). Use to qualify who is driving a post.",
    input_schema: {
      type: "object",
      properties: { platform: { type: "string" }, account_id: { type: "string", description: "handle or account id" } },
      required: ["platform", "account_id"],
    },
  },
  get_post_comments: {
    name: "get_post_comments",
    description: "Pull the comment/reply thread on a specific post to read the actual discourse (objections, vouching).",
    input_schema: {
      type: "object",
      properties: { platform: { type: "string" }, platform_post_id: { type: "string" } },
      required: ["platform", "platform_post_id"],
    },
  },
  surf: {
    name: "surf",
    description:
      "Open a logged-in, READ-ONLY browser sub-agent on X to read reply threads / quote-tweets / For-You that the API can't see. Slow but high-signal — use for the one or two posts that matter most.",
    input_schema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: ["x", "twitter"] },
        subject: { type: "string" },
        brief: { type: "string", description: "what to look for in the threads" },
      },
      required: ["subject", "brief"],
    },
  },
  web_research: {
    name: "web_research",
    description: "Neural web search (Exa) for off-platform context: funding databases, the company blog, prior coverage.",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  update_brief: {
    name: "update_brief",
    description: "Update the entity's persistent brief (thesis lens, emphasize/ignore, known handles) when you learn something durable.",
    input_schema: {
      type: "object",
      properties: {
        thesis: { type: "string" },
        emphasize: { type: "array", items: { type: "string" } },
        ignore: { type: "array", items: { type: "string" } },
        handles: { type: "array", items: { type: "string" } },
      },
    },
  },
  save_report: {
    name: "save_report",
    description:
      "Save a structured findings report for this run (shows in the viewer's Report tab, toggleable with the raw post feed). Call this once near the end of a finder run (companies/deals/gossip/chatter) with the concrete items you found. Each item is one company / deal / rumor / theme, with a 1–2 sentence detail and the real posts backing it (handle + url). Keep it tight — no 'so what' essays.",
    input_schema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["companies", "deals", "gossip", "chatter", "general"] },
        title: { type: "string", description: "e.g. 'Up-and-coming semiconductor companies'" },
        summary: { type: "string", description: "1–2 sentence top-line" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              headline: { type: "string", description: "the company / deal / rumor / theme" },
              detail: { type: "string", description: "what it is / why it matters" },
              tags: { type: "array", items: { type: "string" } },
              sources: {
                type: "array",
                items: {
                  type: "object",
                  properties: { handle: { type: "string" }, platform: { type: "string" }, url: { type: "string" }, metric: { type: "string" } },
                },
              },
            },
            required: ["headline", "detail"],
          },
        },
      },
      required: ["scope", "title", "items"],
    },
  },
};
