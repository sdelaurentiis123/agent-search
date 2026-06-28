import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The browsable artifact: the posts the agent has pulled for an entity.
// order: gravity (default) | velocity | engagement | recency
export async function GET(req: Request) {
  const store = await getStore();
  const url = new URL(req.url);
  const entityId = url.searchParams.get("entityId");
  const order = (url.searchParams.get("order") as any) || "gravity";
  if (!entityId) return Response.json({ error: "entityId required" }, { status: 400 });
  const posts = await store.readPosts(entityId, { topK: 200, order });
  const narratives = await store.readNarratives(entityId);
  return Response.json({ posts, narratives });
}
