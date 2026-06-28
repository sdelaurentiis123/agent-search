// =============================================================================
// Launcher. The /api/run route calls this fire-and-forget; the trail + final
// status land on the bus + in the store. Picks the scripted demo or the real
// Claude loop based on whether ANTHROPIC_API_KEY is set.
// =============================================================================
import { getStore } from "../store";
import { isDemo } from "../config";
import { openStream, publish } from "../bus";
import { runDemo } from "./demo";
import { runAgent } from "./loop";

export async function launchRun(jobId: string) {
  openStream(jobId);
  const store = await getStore();
  const job = await store.getJob(jobId);
  if (!job) {
    publish(jobId, { type: "status", status: "failed", error: "job not found" });
    publish(jobId, { type: "done" });
    return;
  }
  const entity = await store.getEntity(job.entity_id);
  if (!entity) {
    publish(jobId, { type: "status", status: "failed", error: "entity not found" });
    publish(jobId, { type: "done" });
    return;
  }
  const steer = job.steer || "Scan this entity.";
  const run = isDemo()
    ? runDemo({ entity, sessionId: job.session_id, jobId, steer, scope: job.harness })
    : runAgent({ entity, sessionId: job.session_id, jobId, harnessId: job.harness, steer });

  run.catch(async (e) => {
    await store.updateJob(jobId, { status: "failed", error: String(e), finished_at: new Date().toISOString() });
    publish(jobId, { type: "status", status: "failed", error: String(e) });
    publish(jobId, { type: "done" });
  });
}
