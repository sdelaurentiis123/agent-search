import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const store = await getStore();
  const entityId = new URL(req.url).searchParams.get("entityId");
  if (!entityId) return Response.json({ error: "entityId required" }, { status: 400 });
  return Response.json({ sessions: await store.listSessions(entityId) });
}

export async function POST(req: Request) {
  const store = await getStore();
  const body = await req.json();
  if (!body?.entityId) return Response.json({ error: "entityId required" }, { status: 400 });
  const session = await store.createSession(body.entityId, body.title);
  return Response.json({ session });
}
