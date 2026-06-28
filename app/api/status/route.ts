import { isDemo, usePersistence, toolStatus } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lets the UI show the mode banner + which tool lanes are live.
export async function GET() {
  return Response.json({
    demo: isDemo(),
    persistence: usePersistence() ? "supabase" : "memory",
    tools: toolStatus(),
  });
}
