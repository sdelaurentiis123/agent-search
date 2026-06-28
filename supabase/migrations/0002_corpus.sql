-- =============================================================================
-- AgentSearch 0002 — corpus (global facts) + lens (entity-scoped opinion)
--
--   corpus.*  GLOBAL, append-only FACTS. One node per (platform, post_id) across
--             ALL entities. Observation series accrue over time => trajectory.
--   lens.*    ENTITY-SCOPED opinion. Which corpus posts belong to whom (+ the
--             relevance-gate verdict + discovery lane), narrative<->post M:N,
--             and a ledger of model-derived outputs (provenance-tagged).
-- =============================================================================

-- ---- corpus: accounts --------------------------------------------------------
create table if not exists corpus.accounts (
  id                  uuid primary key default gen_random_uuid(),
  platform            text not null,
  platform_account_id text not null,
  handle              text,
  display_name        text,
  account_created_at  timestamptz,
  first_seen_at       timestamptz not null default now(),
  unique (platform, platform_account_id)
);

create table if not exists corpus.account_observation (
  account_id  uuid not null references corpus.accounts(id) on delete cascade,
  observed_at timestamptz not null,
  followers   bigint,
  following   bigint,
  post_count  bigint,
  signals     jsonb not null default '{}'::jsonb,        -- { likely_bot, cluster, ... }
  primary key (account_id, observed_at)
);

-- ---- corpus: posts (GLOBAL node) + observation series ------------------------
create table if not exists corpus.posts (
  id                uuid primary key default gen_random_uuid(),
  platform          text not null,
  platform_post_id  text not null,
  author_account_id uuid references corpus.accounts(id) on delete set null,
  author_handle     text,
  posted_at         timestamptz,
  text              text,
  url               text,
  lang              text,
  watch_priority    numeric,                             -- set from gravity/velocity; drives re-observation
  last_observed_at  timestamptz,
  first_seen_at     timestamptz not null default now(),
  unique (platform, platform_post_id)
);
create index if not exists corpus_posts_watch_idx on corpus.posts (watch_priority desc nulls last);

create table if not exists corpus.post_observation (
  post_id     uuid not null references corpus.posts(id) on delete cascade,
  observed_at timestamptz not null,
  likes       bigint, replies bigint, reposts bigint, quotes bigint, views bigint,
  engagement  bigint not null default 0,                 -- interactions
  reach       bigint not null default 0,                 -- views
  -- derived signals stamped at observation time:
  gravity     numeric,
  velocity    numeric,
  underplayed numeric,
  metrics     jsonb not null default '{}'::jsonb,
  primary key (post_id, observed_at)
);

-- ---- corpus: the observed content graph (immutable facts) --------------------
create table if not exists corpus.content_edges (
  src_node_id uuid not null,
  dst_node_id uuid not null,
  relation    text not null,                             -- quote | reply | repost | mention
  observed_at timestamptz not null default now(),
  primary key (src_node_id, dst_node_id, relation)
);

-- ---- lens: which corpus posts belong to an entity (+ relevance + lane) -------
create table if not exists lens.entity_posts (
  entity_id       uuid not null references public.entities(id) on delete cascade,
  post_id         uuid not null references corpus.posts(id) on delete cascade,
  relevance       real,                                  -- gate verdict, persisted => reads never see noise
  lane            text,                                  -- direct | orbit | ambient
  first_linked_at timestamptz not null default now(),
  primary key (entity_id, post_id)
);
create index if not exists lens_entity_posts_lane_idx on lens.entity_posts (entity_id, lane);

create table if not exists lens.narrative_posts (
  narrative_id uuid not null references public.narratives(id) on delete cascade,
  post_id      uuid not null references corpus.posts(id) on delete cascade,
  primary key (narrative_id, post_id)
);

-- ---- lens: derived model outputs (predictions, forecasts) — provenance-tagged
create table if not exists lens.model_outputs (
  id            uuid primary key default gen_random_uuid(),
  subject_type  text not null,                           -- post | account | narrative | entity
  subject_id    uuid not null,
  kind          text,                                    -- prediction | forecast | topic_flow | ...
  model         text not null,
  model_version text,
  output        jsonb not null default '{}'::jsonb,
  confidence    real,
  produced_at   timestamptz not null default now(),
  outcome       jsonb,
  outcome_score real
);
create index if not exists lens_model_outputs_subj_idx on lens.model_outputs (subject_type, subject_id, produced_at desc);

-- ---- watches: monitoring as a SQL predicate over the observation series ------
create table if not exists public.watches (
  id                uuid primary key default gen_random_uuid(),
  target_type       text not null,                       -- post | account | narrative
  target_id         uuid not null,
  condition_sql     text,
  cadence_default   interval,
  next_due_at       timestamptz,
  last_evaluated_at timestamptz,
  created_by        text,                                -- agent | operator | model
  created_at        timestamptz not null default now()
);
create index if not exists watches_due_idx on public.watches (next_due_at);
