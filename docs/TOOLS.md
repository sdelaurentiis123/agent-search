# Tools

The agent's whole surface is these tools. Each one's schema lives in
`lib/agent/toolspecs.ts` and its handler in `lib/agent/tools.ts`. A harness exposes a
subset (see `harnesses.ts`). Tools whose key is missing are reported **offline** in the
system prompt so the agent won't call them.

| Tool | What it does | Key needed | No-key behavior |
|---|---|---|---|
| **search_posts** | Search a platform and store results as corpus posts linked to the entity. `platform: twitter\|reddit\|news\|all`, `lane: direct\|orbit\|ambient`. | `RAPIDAPI_KEY` (twitter/reddit); `PERIGON_API_KEY`/`NEWSAPI_KEY` (news) | returns **seeded mock posts** so the flow still works |
| **score_posts** | Recompute gravity / velocity / underplayed over the entity's posts; return the top. | none (pure math) | — |
| **read_posts** | Read relevance-clean posts ranked by `gravity\|velocity\|engagement\|recency`. | none | — |
| **write_narrative** | Write/merge a canonical deal storyline (by headline), signed by sentiment + velocity, backed by `evidence_post_ids`. | none | — |
| **read_narratives** | Read existing narratives so the agent builds on prior runs. | none | — |
| **get_account** | Profile an account (followers, operator-vs-bot signals). | `RAPIDAPI_KEY` for live stats | derives a rough profile from observed posts |
| **get_post_comments** | Pull a post's reply thread. | `RAPIDAPI_KEY` / `YOUTUBE_API_KEY` | returns empty + suggests `surf` |
| **surf** | Logged-in, **read-only** browser sub-agent for X — reads reply threads / quote-tweets / For-You the API can't see. Writes (like/follow/post) are blocked. | `BROWSER_USE_API_KEY` (+ `SURF_X_PROFILE_ID`, `GEMINI_API_KEY`) | returns a realistic **mock surf session** |
| **web_research** | Neural web search (Exa) for off-platform context. | `EXA_API_KEY` | returns empty + a note |
| **update_brief** | Persist a durable learning into the entity's thesis brief. | none | — |

There's no `finalize_report` / formatted-memo tool: the agent answers in prose in the
chat, and the posts it pulls are the artifact (browsable in the posts panel, persisted
in the corpus). A run ends when the agent stops calling tools.

## `search_posts` — the one to flag
This is the tool that actually pulls live tweets. **`RAPIDAPI_KEY`** is the gate. Get a
key at [rapidapi.com](https://rapidapi.com) and subscribe to:
- **twitter-api45** (host `twitter-api45.p.rapidapi.com`) — used for X. The handler
  queries both `Top` and `Latest` and merges.
- **reddit3** (host `reddit3.p.rapidapi.com`) — used for Reddit.

Different RapidAPI Twitter providers return slightly different JSON; the handler is
defensive but if you swap providers, adjust the field mapping in
`lib/agent/scrapers.ts → searchTwitter()` (the `metrics`/handle/id fields).

## `surf` — one-time setup (live)
`surf` opens a *logged-in* cloud browser. You log into X once, save that browser
profile, and reuse it read-only after that:
1. Create a [browser-use](https://browser-use.com) account → `BROWSER_USE_API_KEY`.
2. Create a browser profile, open x.com in it, and log in (their dashboard or API).
3. Put that profile's id in `SURF_X_PROFILE_ID`. (the reference prototype's Python version injects
   cookies once into the profile; the cloud profile then self-refreshes its session.)
4. `GEMINI_API_KEY` lets surf "watch" a video/screenshot inside a tweet.

The live call is wrapped so any failure degrades to the mock session — the demo never
breaks. The exact browser-use task endpoint can vary by account/version; the call site
is `lib/agent/surf.ts` and is the one place you may need to adjust.

> `surf` is intentionally **read-only**: it never likes, follows, posts, or DMs. Keep it
> that way — the throttling + read-only guard are what keep a logged-in account safe.

## Adding a tool
1. Add a spec to `TOOL_SPECS` in `toolspecs.ts` (name, description, JSON schema).
2. Add a handler to `HANDLERS` in `tools.ts` `(args, ctx) => result`. Use
   `ctx.store` to read/write and return a small JSON result.
3. Add the tool name to the relevant harness(es) in `harnesses.ts`.
That's it — the loop will offer it to Claude on the next run.
