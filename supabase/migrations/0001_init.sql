-- =============================================================================
-- AgentSearch 0001 — public schema (the app spine)
-- A three-layer entity-tracking data model, repurposed for VC deal-flow tracking.
-- NOTE: auth.users FKs + RLS are intentionally omitted for the bare-bones,
-- no-accounts build. See docs/DATA_MODEL.md for how to re-add multi-tenant RLS.
-- =============================================================================

create schema if not exists corpus;
create schema if not exists lens;

-- ---- enums ------------------------------------------------------------------
do $$ begin
  create type sentiment_label    as enum ('positive','negative','neutral','mixed');
  create type narrative_velocity as enum ('accelerating','steady','fading');
  create type narrative_status   as enum ('active','fading','archived');
  create type session_status     as enum ('active','archived');
  create type job_status         as enum ('queued','running','succeeded','partial','failed');
  create type event_kind         as enum ('tool_call','tool_result','thought','finding','finalize');
  create type event_severity     as enum ('info','warning','danger');
exception when duplicate_object then null; end $$;

-- ---- entities: the tracked subjects (startups, founders, investors, sectors) -
create table if not exists public.entities (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  name         text not null,                          -- canonical search term / handle
  display_name text,
  type         text,                                    -- startup | founder | investor | sector | fund
  brief        jsonb not null default '{}'::jsonb,      -- { thesis, emphasize[], ignore[], handles[] }
  created_at   timestamptz not null default now()
);

-- ---- sessions: a chat thread focused on one entity ---------------------------
create table if not exists public.sessions (
  id         uuid primary key default gen_random_uuid(),
  entity_id  uuid not null references public.entities(id) on delete cascade,
  title      text,
  status     session_status not null default 'active',
  created_at timestamptz not null default now()
);
create index if not exists sessions_entity_idx on public.sessions (entity_id, created_at desc);

-- ---- jobs: one agent run (one harness execution) -----------------------------
create table if not exists public.jobs (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions(id) on delete cascade,
  entity_id   uuid not null references public.entities(id) on delete cascade,
  harness     text not null,                            -- deal_scan | question | drill | re_steer
  steer       text,
  status      job_status not null default 'queued',
  model       text,
  cost_usd    numeric(12,5) not null default 0,
  error       text,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists jobs_session_idx on public.jobs (session_id, created_at);

-- ---- narratives: canonical deal-flow storylines (merge by canonical_key) -----
create table if not exists public.narratives (
  id            uuid primary key default gen_random_uuid(),
  entity_id     uuid not null references public.entities(id) on delete cascade,
  canonical_key text,
  headline      text not null,
  summary       text,
  sentiment     sentiment_label,
  share_of_voice numeric,
  velocity      narrative_velocity not null default 'steady',
  platforms     text[] not null default '{}',
  status        narrative_status not null default 'active',
  confidence    numeric,                                -- 0..1 from distinct authors + platform spread
  first_seen    timestamptz not null default now(),
  last_updated  timestamptz not null default now(),
  unique (entity_id, canonical_key)
);
create index if not exists narratives_entity_idx on public.narratives (entity_id, status);

create table if not exists public.narrative_history (
  id           uuid primary key default gen_random_uuid(),
  narrative_id uuid not null references public.narratives(id) on delete cascade,
  state        jsonb,                                    -- { share_of_voice, sentiment, velocity }
  ts           timestamptz not null default now()
);

-- ---- reports: versioned deal brief / diligence memo (the artifact) -----------
create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.sessions(id) on delete cascade,
  entity_id     uuid not null references public.entities(id) on delete cascade,
  version       integer not null,
  report_object jsonb not null,
  headline      text,
  status        text not null default 'draft',          -- draft | final
  created_at    timestamptz not null default now(),
  unique (session_id, version)
);
create index if not exists reports_entity_idx on public.reports (entity_id, created_at desc);

-- ---- agent_run_events: append-only trail + cost ledger -----------------------
create table if not exists public.agent_run_events (
  id             uuid primary key default gen_random_uuid(),
  job_id         uuid not null references public.jobs(id) on delete cascade,
  entity_id      uuid references public.entities(id) on delete cascade,
  seq            integer not null,
  kind           event_kind not null,
  tool           text,
  args           jsonb,
  result_summary text,
  severity       event_severity,
  model          text,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  cost_usd       numeric(12,5) not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists agent_run_events_job_idx on public.agent_run_events (job_id, seq);

-- ---- comments: drill-only discourse on a post --------------------------------
create table if not exists public.comments (
  id                  uuid primary key default gen_random_uuid(),
  entity_id           uuid not null references public.entities(id) on delete cascade,
  post_id             uuid,                              -- corpus.posts(id)
  handle              text,
  body                text,
  sentiment           sentiment_label,
  engagement          bigint not null default 0,
  created_at          timestamptz not null default now()
);
