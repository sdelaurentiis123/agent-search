# The Harness

The "harness" is the agent runtime: the loop that hands Claude a system prompt + a
budgeted subset of tools and lets it work until it produces a deal memo. This is a
faithful, trimmed port of the reference prototype's `a separate worker`, collapsed from a
separate worker process into the Next.js server so it runs from one `npm run dev`.

## The loop (`lib/agent/loop.ts`)

```
system  = system.md  +  now  +  entity brief  +  harness.prompt  +  offline-tool note
tools   = harness.tools  (an allowlist subset — the agent never sees tools it can't use)
messages = [ { user: the steer } ]

for turn in 0..16:
    if over budget -> inject "BUDGET_HALT: wrap up and answer now"
    stream Claude (system + tools both prompt-cached)
      -> forward text deltas to the trail as `token` events (this is the chat answer)
    for each tool_use:
        emit tool_call -> run handler -> emit tool_result -> append tool_result message
    if no tool_use this turn -> the streamed text was the answer, stop
update job status (succeeded | failed); emit `done`
```

There is **no `finalize_report`** and no formatted report object. The agent is a chat
agent: it pulls posts (which land in `corpus`/`lens` and show up in the posts panel via
`/api/posts`) and answers in prose. The run ends when it stops calling tools.

Everything the agent does is streamed over an in-process bus (`lib/bus.ts`) to the
browser via Server-Sent Events (`/api/trail`). The studio renders that as the live
trail you see in the middle column.

### Faithful pieces
- **Provider:** Anthropic Claude only (`lib/agent/anthropic.ts`). Default model
  `claude-sonnet-4-6`; relevance-gate work would use `claude-haiku-4-5`.
- **Prompt caching:** the system block and the last tool are tagged
  `cache_control: ephemeral`, so each turn only re-bills the new tokens.
- **Budget gates:** every harness declares `maxToolCalls / maxUsd / maxWallClockMs`.
  The loop counts tool calls + sums a token-cost ledger and halts gracefully.
- **Writes go through tools.** The model has no scratch DB — `search_posts` and
  `write_narrative` are how state changes; `read_posts` / `read_narratives` are how it
  sees state. The pulled posts are the durable artifact (the corpus), browsable in the
  posts panel.

### Simplified vs the reference prototype (deliberately, for a local single-user tool)
- One process, not web + worker behind a shared-secret handshake.
- No auth / RLS (single user). Re-add per `docs/DATA_MODEL.md` for multi-GP use.
- The relevance gate is a cheap local heuristic (`gate()` in `tools.ts`) rather than
  a Haiku judge + vision pass. Swap in a model call if you want the full version.
- **No formatted report / PDF.** the reference prototype composed a versioned `ReportObject` deal memo;
  here the deliverable is the chat answer + the clickable post feed. (The `reports`
  table + `createReport` still exist in the store if you ever want to bring memos back.)

## Harnesses (`lib/agent/harnesses.ts`)

A harness = tool allowlist + budget + a steer paragraph. Three ship:

| Harness | When | Tools | Budget |
|---|---|---|---|
| `deal_scan` | first scan of an entity (the **Scan** pill) | all | 28 calls / $3 / 7m |
| `question` | a specific follow-up (the **Ask** pill) | read-mostly + targeted search | 14 / $2 / 4m |
| `drill` | go deep on one post/thread/account (the **Drill** pill) | comments, account, surf, narrative | 14 / $3 / 6m |

The UI's depth pills (Scan / Ask / Drill) pick the harness; the textarea is the steer.
Add a harness by adding an entry here — same agent, new entry-prompt + budget.

## The method (`lib/agent/system.md`)

The system prompt encodes the analyst's instincts — **CASCADE**: frame (read brief +
prior narratives) → inject (search subject-anchored, X first) → gate (drop noise) →
reconcile & descend (score, read by gravity, drill what matters) → measure → answer in
prose, then stop. The hard rules matter: *engagement ≠ reach*, *cite real posts by
@handle*, and **no invented 0–100 "deal score"** — talk about the real per-post metrics
(gravity / velocity) and what the posts actually say, and let the investor judge.

## Demo vs live (`lib/config.ts`, `lib/agent/run.ts`)

`launchRun()` picks the path: with `ANTHROPIC_API_KEY` it runs the real loop above;
without, it runs `lib/agent/demo.ts`, a deterministic script that calls the **same
tool handlers** (search → score → read → surf → narrate) against the same store and
streams a short conversational read, so the demo genuinely populates the post feed and
answers in chat. The only difference is who's deciding the moves.
