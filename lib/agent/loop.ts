// =============================================================================
// The chat-agent loop. Composes system.md + the harness steer, hands Claude the
// harness's tool subset, and runs a streaming tool-use loop:
//   think → call tool → observe → … → answer in prose → stop.
// No finalize step: the run ends when the agent stops calling tools (its last
// streamed text is the answer). Posts it pulls land in the corpus + the panel.
// =============================================================================
import fs from "node:fs";
import path from "node:path";
import type { Entity, Harness, ToolContext, TrailEvent } from "../types";
import { getStore } from "../store";
import { getHarness } from "./harnesses";
import { TOOL_SPECS } from "./toolspecs";
import { HANDLERS } from "./tools";
import { anthropic, costOf } from "./anthropic";
import { offlineToolNote } from "../config";
import { publish } from "../bus";

const MAX_TURNS = 26;

function loadLib(file: string): string {
  try {
    return fs.readFileSync(path.join(process.cwd(), "lib", "agent", file), "utf8");
  } catch {
    return "";
  }
}

export async function runAgent(opts: { entity: Entity; sessionId: string; jobId: string; harnessId: string; steer: string }) {
  const store = await getStore();
  const harness: Harness = getHarness(opts.harnessId);
  const emit = (e: TrailEvent) => publish(opts.jobId, e);

  await store.updateJob(opts.jobId, { status: "running" });
  emit({ type: "status", status: "running" });

  const tally = { toolCalls: 0, costUsd: 0 };
  const ctx: ToolContext = { store, entity: opts.entity, sessionId: opts.sessionId, jobId: opts.jobId, emit, tally };

  const now = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "full", timeStyle: "short" });
  const briefBlock = JSON.stringify(opts.entity.brief, null, 2);
  const system =
    `${loadLib("system.md")}\n\n---\n` +
    `# Now\nCurrent time: ${now} (ET).\n\n---\n` +
    `# Entity in scope\nName: ${opts.entity.name} (${opts.entity.type})\nBrief:\n${briefBlock}\n\n---\n` +
    `# This turn\n${harness.prompt}\n\n` +
    (offlineToolNote() ? `${offlineToolNote()}\n\n` : "") +
    `Stay within budget (${harness.budget.maxToolCalls} tool calls). When you've answered, just stop.`;

  const tools = harness.tools.filter((t) => TOOL_SPECS[t]).map((t) => TOOL_SPECS[t]);
  const messages: any[] = [{ role: "user", content: opts.steer || "Scan this entity for deal-flow signal." }];

  try {
    const isFinder = ["companies", "deals", "gossip", "chatter", "deal_scan"].includes(opts.harnessId);
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const nearLimit = tally.toolCalls >= harness.budget.maxToolCalls || tally.costUsd >= harness.budget.maxUsd || turn >= MAX_TURNS - 4;
      if (nearLimit) {
        messages.push({
          role: "user",
          content: isFinder
            ? "WRAP UP NOW — you're near the limit. Stop searching. Call save_report with the findings you have, then give a 2–3 sentence read."
            : "WRAP UP NOW — you're near the limit. Give your answer in prose.",
        });
      }

      const stream = anthropic().messages.stream({
        model: harness.model,
        max_tokens: 4000,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] as any,
        tools: tools.map((t, i) => (i === tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" } } : t)) as any,
        messages,
      });

      stream.on("text", (delta: string) => emit({ type: "token", text: delta }));
      const resp = await stream.finalMessage();

      tally.costUsd += costOf(harness.model, resp.usage?.input_tokens ?? 0, resp.usage?.output_tokens ?? 0);
      messages.push({ role: "assistant", content: resp.content });

      const toolUses = (resp.content as any[]).filter((b) => b.type === "tool_use");
      if (!toolUses.length) break; // the streamed text was the answer — done.

      const results: any[] = [];
      for (const tu of toolUses) {
        tally.toolCalls++;
        const seq = tally.toolCalls;
        emit({ type: "tool_call", seq, tool: tu.name, args: tu.input });
        await store.appendEvent(opts.jobId, { seq, kind: "tool_call", tool: tu.name, args: tu.input });
        let result: any;
        try {
          const handler = HANDLERS[tu.name];
          if (!handler) throw new Error(`unknown tool ${tu.name}`);
          result = await handler(tu.input, ctx);
        } catch (e) {
          result = { error: (e as Error).message };
          emit({ type: "tool_result", seq, tool: tu.name, summary: `error: ${(e as Error).message}`, severity: "danger" });
        }
        const summary = summarize(tu.name, result);
        emit({ type: "tool_result", seq, tool: tu.name, summary });
        await store.appendEvent(opts.jobId, { seq, kind: "tool_result", tool: tu.name, result_summary: summary });
        results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(result).slice(0, 8000) });
      }
      messages.push({ role: "user", content: results });
    }

    await store.updateJob(opts.jobId, { status: "succeeded", cost_usd: tally.costUsd, finished_at: new Date().toISOString() });
    emit({ type: "status", status: "succeeded", cost_usd: tally.costUsd });
    emit({ type: "done" });
  } catch (e) {
    await store.updateJob(opts.jobId, { status: "failed", error: (e as Error).message, finished_at: new Date().toISOString() });
    emit({ type: "status", status: "failed", error: (e as Error).message });
    emit({ type: "done" });
  }
}

function summarize(tool: string, result: any): string {
  if (!result) return "ok";
  if (result.error) return `error: ${result.error}`;
  switch (tool) {
    case "search_posts":
      return `stored ${result.stored}, dropped ${result.dropped} (${result.platform}/${result.lane})`;
    case "score_posts":
      return `scored ${result.count}; top gravity ${result.top_gravity?.[0]?.gravity ?? "-"}, top underplayed ${result.top_underplayed?.[0]?.underplayed ?? "-"}×`;
    case "read_posts":
      return `read ${Array.isArray(result) ? result.length : 0} posts`;
    case "write_narrative":
      return `narrative "${result.headline}" (${result.sentiment ?? "?"}, ${result.evidence} sources)`;
    case "read_narratives":
      return `${Array.isArray(result) ? result.length : 0} narratives`;
    case "get_account":
      return `@${result.handle} · ${result.followers ?? "?"} followers`;
    case "surf":
      return `${result.mode} surf: ${result.sentiment} (${result.findings?.length ?? 0} findings)`;
    default:
      return typeof result === "object" ? "ok" : String(result).slice(0, 120);
  }
}
