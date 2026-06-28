import { subscribe } from "@/lib/bus";
import type { TrailEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Server-Sent Events stream of the live agent trail for a job. Replays the
// backlog (so a late connection still sees the whole run), then streams live.
export async function GET(req: Request) {
  const jobId = new URL(req.url).searchParams.get("job");
  if (!jobId) return new Response("job required", { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (e: TrailEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          /* closed */
        }
      };

      const { backlog, unsubscribe, done } = subscribe(jobId, (e) => {
        send(e);
        if (e.type === "done") {
          unsubscribe();
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      });

      for (const e of backlog) send(e);
      if (done) {
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* noop */
        }
      }

      req.signal.addEventListener("abort", () => {
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* noop */
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
