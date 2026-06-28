import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getStore();
  return Response.json({ entities: await store.listEntities() });
}

export async function POST(req: Request) {
  const store = await getStore();
  const body = await req.json();
  if (!body?.name) return Response.json({ error: "name required" }, { status: 400 });
  const entity = await store.createEntity({
    name: body.name,
    type: body.type || "startup",
    display_name: body.display_name,
    brief: body.brief || (body.thesis ? { thesis: body.thesis, handles: body.handles } : {}),
  });
  return Response.json({ entity });
}
