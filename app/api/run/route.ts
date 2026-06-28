import { getStore } from "@/lib/store";
import { launchRun } from "@/lib/agent/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Start an agent run. Creates a session if one isn't passed, creates the job,
// fires the run (fire-and-forget — the trail streams over /api/trail), and
// returns { jobId, sessionId } immediately.
export async function POST(req: Request) {
  const store = await getStore();
  const body = await req.json();
  const entityId = body.entityId;
  if (!entityId) return Response.json({ error: "entityId required" }, { status: 400 });
  const entity = await store.getEntity(entityId);
  if (!entity) return Response.json({ error: "entity not found" }, { status: 404 });

  let sessionId = body.sessionId as string | undefined;
  if (!sessionId) {
    const session = await store.createSession(entityId, body.steer ? String(body.steer).slice(0, 60) : `Scan · ${entity.name}`);
    sessionId = session.id;
  }
  const harness = body.harness || "deal_scan";
  const job = await store.createJob({ sessionId, entityId, harness, steer: body.steer });

  // fire and forget
  launchRun(job.id);

  return Response.json({ jobId: job.id, sessionId });
}
