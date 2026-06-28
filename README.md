# AgentSearch

**An AI agent that reads X/Twitter (and Reddit) hunting for alpha — the up-and-coming companies, deals, and people that aren't obvious yet.**

You pick a topic (a sector, a founder, a thesis). The agent searches live, scores every post, and digs *past* the consensus names toward the small accounts punching above their weight — where early signal actually lives. It hands you a tight findings report **and** the raw, clickable post feed, and you can keep chatting with it.

It runs locally. There's a **zero-setup demo** (no keys, no account), and you go live by pasting your own API keys — either in the app or in a `.env.local`.

```bash
npm install
npm run dev          # → http://localhost:3000
```

That's the demo: seeded data, a scripted run, the full UI. To make it real, read on.

---

## 1. The idea in 30 seconds

- **Entities** are the things you track — a sector (`AI voice agents`), a founder (`@levelsio`), a company, a fund.
- **Scopes** are the lens you run through: **Companies · Deals · Gossip · Chatter · Ask**.
- The agent runs a tool-use loop: *search → score → read → drill → report*. You watch it reason live in the chat.
- It ranks by **alpha signal**, not popularity:
  - **underplayed** = engagement ÷ the author's follower base. A 5k-follower account getting 2k likes (40×) beats a 1M-follower influencer's routine post. This is the default sort.
  - **velocity** = how fast a post is accelerating from a low base.
  - **gravity** (raw weight) is used mostly to identify what's already consensus so it can be *skipped*.
- Output is two toggleable views: a **Report** (clean findings list, leading with the least-obvious names) and a **Feed** (every post it pulled, clickable through to the real tweet).

---

## 2. Go live — add your keys

Two ways, both fine:

**A) In the app (fastest).** Click **+ Add keys** (top banner) or **⚙ Keys** (sidebar). Paste your keys, hit Save — they take effect immediately, no restart. They live in the server's memory only (gone when you stop `npm run dev`).

**B) In `.env.local` (permanent).** Copy the template and fill in what you have:
```bash
cp .env.example .env.local
# then restart: npm run dev
```

### What each key unlocks

| Key | Unlocks | Required? |
|---|---|---|
| **`ANTHROPIC_API_KEY`** | The real agent (Claude). Without it you get the scripted demo. | **Yes, to think.** [console.anthropic.com](https://console.anthropic.com) |
| **`RAPIDAPI_KEY`** | **Live X/Twitter + Reddit** posts via `search_posts`. ← *this is the key that pulls real tweets.* | **Yes, to pull live.** See setup below. |
| `DATABASE_URL` + Supabase keys | Persistence + the full entity graph (otherwise in-memory, resets on restart). | Optional |
| `BROWSER_USE_API_KEY` (+ `SURF_X_PROFILE_ID`, `GEMINI_API_KEY`) | `surf` — a read-only logged-in browser that reads reply threads the API can't see. | Optional |
| `PERIGON_API_KEY` / `NEWSAPI_KEY` | The news lane of `search_posts`. | Optional |
| `EXA_API_KEY` | `web_research` — off-platform context (funding DBs, blogs). | Optional |

Any key you leave out just marks that tool offline (or, for `search_posts`, it falls back to clearly-labeled **sample** posts so the loop still runs). The agent is told what's live vs. sample vs. offline and won't fabricate.

### Setting up RapidAPI (the live-tweets key)
1. Make an account at [rapidapi.com](https://rapidapi.com).
2. Subscribe (free tiers exist) to **`twitter-api45`** (host `twitter-api45.p.rapidapi.com`) and **`reddit3`** (host `reddit3.p.rapidapi.com`).
3. Copy your RapidAPI key into the Keys panel or `.env.local`.

> If you swap to a different RapidAPI Twitter provider, the response shape differs — adjust the field mapping in `lib/agent/scrapers.ts → searchTwitter()`.

---

## 3. Persistence — Supabase (optional)

The in-memory store is great for trying it out but forgets everything on restart and has no cross-entity graph. For the real thing:

1. Create a free project at [supabase.com](https://supabase.com).
2. **Project Settings → Database** → copy the **Session pooler** connection string into `DATABASE_URL`. Copy the Project URL + anon + service_role keys into `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`.
3. Apply the schema:
   ```bash
   npm install pg        # the live store needs it
   npm run db:push       # runs supabase/migrations/*.sql (idempotent)
   ```
   (Or paste the two files in `supabase/migrations/` into the Supabase SQL editor.)

On next start it detects `DATABASE_URL` and uses Postgres automatically. The schema ships **without auth/RLS** — it's a single-user local tool. `docs/DATA_MODEL.md` shows how to re-add multi-tenant row-level security if you ever want a shared deployment.

---

## 4. Using it

1. Pick (or **+ Track**) an entity on the left. A good entity for alpha is a *theme* with a thesis, e.g. name `emerging AI infra startups`, thesis `up-and-coming, non-obvious — skip the megacaps`.
2. Choose a **scope** pill and hit Enter (or type a steer first):
   - **Companies** — name the up-and-coming startups; demotes household names to "context, skip".
   - **Deals** — early/under-covered raises, stealth rounds, new micro-funds.
   - **Gossip** — who's quietly leaving to build, who credible operators are vouching for, stealth moves.
   - **Chatter** — the *emerging* themes accelerating from a low base.
   - **Ask** — free-form chat over what's been pulled.
3. Watch it work in the chat (the live trail). When it's done it drops a 2–3 sentence read and saves a **Report**.
4. Toggle **Report ⇄ Feed** top-right. In the Feed, sort by **Alpha** (default), Velocity, Gravity, etc. The green `↑ N× exp` badge is the underplayed multiplier — your alpha tell. Click any card to open the real post.

**Timing:** a live finder run takes **~90–120s** (the API returns Top + Latest per query, and the agent searches a handful of times before synthesizing). You'll see the trail stream the whole time.

---

## 5. How it works

```
You ──chat──▶ Studio (Next.js, 3-column: entities · chat+trail · report/feed)
                 │  POST /api/run
                 ▼
            Harness loop  (lib/agent/loop.ts)
                 │  system.md (the alpha mandate) + the scope's lens + tool budget
                 │  Claude: think → call tool → observe → … → save_report → answer
                 ▼
   ┌─────────────┼───────────────────────────────────────────┐
   ▼             ▼                                            ▼
 search_posts   score_posts / read_posts                  surf / get_account /
 (scrapers.ts)  (scoring.ts: gravity · velocity ·          write_narrative / web_research
   │             underplayed)                                  │
   └────────────── Store (corpus posts + lens links + narratives + reports) ───────┘
                 │   in-memory  OR  Postgres (public / corpus / lens)
                 ▼
   chat answer ──SSE──▶ conversation   ·   posts ──▶ Feed   ·   findings ──▶ Report
```

- **The harness** (`lib/agent/`) is the part to tinker with. `system.md` is the analyst's brain (the alpha mandate); `harnesses.ts` defines the scopes + budgets; `tools.ts` / `toolspecs.ts` are the tools; `scrapers.ts` is the data; `scoring.ts` is the math.
- **Entity tracking** is a three-layer model: `corpus.*` holds global post facts + an append-only observation series (so you get *trajectory*), `lens.*` scopes posts to an entity with a relevance verdict, `public.*` is the app spine (entities, sessions, jobs, narratives, reports).
- **The UI** is `components/Studio.tsx` (the 3-column app), `PostsPanel.tsx` (the alpha-sorted feed), `FindingsReport.tsx` (the report).

Deeper detail: **`docs/HARNESS.md`**, **`docs/DATA_MODEL.md`**, **`docs/TOOLS.md`**.

---

## 6. Make it yours

- **Change the instincts** — `lib/agent/system.md` is what counts as alpha and what to skip.
- **Tune a scope** — `lib/agent/harnesses.ts` (each scope's lens + tool budget). Add a new scope here and a pill in `components/Studio.tsx`.
- **Add a data source** — a function in `lib/agent/scrapers.ts` + a tool in `toolspecs.ts`/`tools.ts` (e.g. a Crunchbase/funding API, a Discord, LinkedIn).
- **Change the alpha math** — `lib/agent/scoring.ts` (gravity / velocity / underplayed).
- **Reshape the cards/report** — `components/PostsPanel.tsx`, `components/FindingsReport.tsx`.
- **Seed your own demo data** — `lib/agent/seed.ts`.

---

## 7. Project layout

```
app/                  Next.js App Router — pages + /api routes (run, trail SSE, posts, keys, entities…)
components/           Studio.tsx · PostsPanel.tsx · FindingsReport.tsx
lib/
  agent/              THE HARNESS — loop, system prompt, scopes, tools, scrapers, surf, scoring, demo
  store.ts            data-layer interface + in-memory store
  pg-store.ts         Postgres-backed store (public / corpus / lens)
  config.ts           key detection (demo vs live, which tools are online) + runtime key overrides
  bus.ts              in-process SSE event bus
  types.ts            shared contracts
supabase/migrations/  0001_init.sql (public)  +  0002_corpus.sql (corpus + lens)
docs/                 HARNESS.md · DATA_MODEL.md · TOOLS.md
```

---

## 8. Troubleshooting

- **"It just says sample data."** You have an Anthropic key but no `RAPIDAPI_KEY`. Add it for live tweets.
- **Runs feel slow (~2 min).** Normal — live API latency + multiple searches. The trail streams so you can watch.
- **Reddit returns nothing / 429.** Reddit (`reddit3`) rate-limits aggressively on free tiers; Twitter is the workhorse. Not fatal.
- **Alpha badges are empty on a live entity.** They need follower counts. The Twitter provider returns them; if you swapped providers, map `followers_count` in `scrapers.ts`.
- **Data vanished after restart.** You're on the in-memory store. Add Supabase for persistence.
- **Reset to the demo.** Stop `npm run dev` (clears in-memory keys) or set `AGENTSEARCH_DEMO=1`.

---

## Security

- No keys are committed. `.env.local` is gitignored; the in-app Keys panel keeps keys in server memory only and never returns key *values* (only booleans).
- The schema has no auth — keep this local, or add RLS (see `docs/DATA_MODEL.md`) before exposing it.
- `surf` is deliberately **read-only**: it never likes, follows, posts, or DMs.
