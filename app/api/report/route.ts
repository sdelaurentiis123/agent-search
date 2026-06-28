import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const store = await getStore();
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const session = url.searchParams.get("session");
  const report = id ? await store.getReport(id) : session ? await store.latestReport(session) : null;
  if (!report) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ report });
}
