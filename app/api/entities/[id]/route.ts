import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const store = await getStore();
  const body = await req.json();
  const entity = await store.updateEntity(params.id, body);
  if (!entity) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ entity });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const store = await getStore();
  await store.deleteEntity(params.id);
  return Response.json({ ok: true });
}
