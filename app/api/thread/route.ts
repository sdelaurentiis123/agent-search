import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Load a thread: its narratives + latest report. (Events are per-job; the live
// trail comes over /api/trail. This restores a thread the user clicks back to.)
export async function GET(req: Request) {
  const store = await getStore();
  const sessionId = new URL(req.url).searchParams.get("session");
  if (!sessionId) return Response.json({ error: "session required" }, { status: 400 });
  const session = await store.getSession(sessionId);
  if (!session) return Response.json({ error: "not found" }, { status: 404 });
  const report = await store.latestReport(sessionId);
  const narratives = await store.readNarratives(session.entity_id);
  return Response.json({ session, report, narratives });
}
