# Data model — entity tracking

AgentSearch keeps the reference prototype's three-layer model. The point of the split: **facts** the
platform reported (immutable, global, accruing over time) are kept apart from
**opinion** (which posts belong to which entity, how relevant, what story they tell)
and from the **app spine** (entities, threads, runs, reports). That separation is
what lets you track *trajectory* (re-observe a post and append, never overwrite) and
share a post across entities (it's one global node, scoped by links).

```
public.*  (app spine)            corpus.*  (global FACTS)           lens.*  (entity OPINION)
 ────────────────────             ─────────────────────             ────────────────────────
 entities                         accounts                          entity_posts
 sessions                          └ account_observation  (series)    (entity ↔ post + relevance + lane)
 jobs                             posts   (one node / platform post) narrative_posts (narrative ↔ post, M:N)
 narratives                        └ post_observation     (series)   model_outputs (derived, provenance)
  └ narrative_history             content_edges (quote/reply/…)
 reports (versioned)
 agent_run_events (trail+cost)
 comments · watches
```

## The corpus (global facts) — `supabase/migrations/0002_corpus.sql`

- **`corpus.posts`** — one row per `(platform, platform_post_id)` across *all*
  entities. Holds the immutable text/url/author. `watch_priority` (set from
  gravity/velocity) drives which posts are worth re-observing.
- **`corpus.post_observation`** — *append-only* time series keyed
  `(post_id, observed_at)`. Each scrape appends likes/replies/reposts/quotes/views +
  the derived `gravity / velocity / underplayed`. Two observations = real velocity
  (Δengagement/Δt) instead of the one-shot proxy. **This is the table that makes
  "is attention accelerating?" answerable.**
- **`corpus.accounts` / `corpus.account_observation`** — same pattern for accounts
  (follower trajectory, bot/operator signals).
- **`corpus.content_edges`** — the observed graph (quote / reply / repost / mention).

## The lens (entity-scoped opinion)

- **`lens.entity_posts`** — the M:N link from an entity to its corpus posts, carrying
  the **relevance** verdict (the gate's decision, *persisted*, so every later read is
  noise-free) and the **lane**: `direct` (name/handle match) · `orbit` (the subject's
  own / adjacent activity) · `ambient` (thesis-context query). A post can cross lanes
  as it becomes more relevant.
- **`lens.narrative_posts`** — narratives ↔ posts, many-to-many (one post can back
  several storylines).
- **`lens.model_outputs`** — a provenance-tagged ledger for derived/predicted things
  (e.g. "likely to raise within 2 quarters", confidence, and later the outcome), so
  model output never gets confused with observed fact and you can backtest it.

## The app spine — `0001_init.sql`

- **`entities`** — the tracked subjects. `type ∈ startup|founder|investor|sector|fund`.
  `brief` (jsonb) is the persistent thesis lens: `{ thesis, emphasize[], ignore[],
  handles[] }`. The agent reads it to frame every run.
- **`sessions` → `jobs` → `agent_run_events`** — a chat thread, the agent runs inside
  it, and the append-only trail of each run (also the token/cost ledger).
- **`narratives` (+ `narrative_history`)** — canonical, merged storylines keyed by
  `canonical_key` (slug of the headline), signed by sentiment + velocity, with a
  `confidence` derived from distinct authors × platform spread. History snapshots let
  you read momentum across runs.
- **`reports`** — the deliverable, versioned per session. `report_object` (jsonb) is
  the full memo the UI renders.
- **`watches`** — monitoring as a SQL predicate over the observation series (schema is
  ready; wire a cron to evaluate `next_due_at` for live alerting).

## What changed from the reference prototype
- `entities.type` now means startups/founders/investors/sectors, and `brief` is a VC
  thesis lens. Narratives are deal storylines (traction / capital / objection).
- **No `auth.users` FK and no RLS** — this is a local, single-user tool. To make it
  multi-tenant: add `created_by uuid` + an `entity_members(entity_id, user_id)` table,
  enable RLS, and gate every read with
  `entity_id in (select entity_id from entity_members where user_id = auth.uid())`.
  (That's exactly how the reference prototype does it.) The worker would then use the service-role key
  to bypass RLS for writes, and the studio the anon key for reads.

## The two stores
The same `Store` interface (`lib/store.ts`) backs both: an in-memory implementation
(seeded, for the demo) and `PgStore` (`lib/pg-store.ts`, a thin repo over a `pg` pool
that performs the dual-write: upsert `corpus.posts` → append `corpus.post_observation`
→ link `lens.entity_posts`). Set `DATABASE_URL` to switch; nothing else changes.
