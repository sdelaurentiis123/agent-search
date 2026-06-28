"use client";
import React, { useEffect, useState } from "react";
import type { Post, Narrative } from "@/lib/types";

const ORDERS = [
  { id: "underplayed", label: "Alpha" },
  { id: "velocity", label: "Velocity" },
  { id: "gravity", label: "Gravity" },
  { id: "engagement", label: "Engagement" },
  { id: "recency", label: "Recent" },
];

function fmt(n: number) {
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "K";
  return String(n);
}
function ago(iso?: string | null) {
  if (!iso) return "";
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600_000);
  if (h < 1) return "just now";
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}
const velClass = (v?: number | null) => (v == null ? "" : v > 200 ? "fast" : v < 20 ? "slow" : "");
const velLabel = (v?: number | null) => (v == null ? "—" : v > 200 ? "accelerating" : v < 20 ? "fading" : "steady");

export default function PostsPanel({ entityId, refreshKey }: { entityId: string | null; refreshKey: number }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [narratives, setNarratives] = useState<Narrative[]>([]);
  const [order, setOrder] = useState("underplayed");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!entityId) {
      setPosts([]);
      setNarratives([]);
      return;
    }
    setLoading(true);
    fetch(`/api/posts?entityId=${entityId}&order=${order}`)
      .then((r) => r.json())
      .then((d) => {
        setPosts(d.posts || []);
        setNarratives(d.narratives || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [entityId, order, refreshKey]);

  if (!entityId) {
    return (
      <div className="placeholder">
        <div className="big">No entity selected</div>
        <div className="mono">pick one on the left to see its posts</div>
      </div>
    );
  }

  return (
    <div className="posts-wrap">
      {narratives.length > 0 && (
        <div className="narr-strip">
          {narratives.slice(0, 6).map((n) => (
            <span key={n.id} className={`narr-pill ${n.sentiment || ""}`} title={n.summary || ""}>
              {n.headline}
            </span>
          ))}
        </div>
      )}

      {posts.length === 0 ? (
        <div className="placeholder">
          <div className="big">{loading ? "Loading posts…" : "No posts yet"}</div>
          <div className="mono">{loading ? "" : "run a scan or ask the agent to pull posts"}</div>
        </div>
      ) : (
        <div className="post-cards">
          {posts.map((p) => (
            <a key={p.id} className="post-card" href={p.url || "#"} target="_blank" rel="noreferrer" onClick={(e) => !p.url && e.preventDefault()}>
              <div className="pc-head">
                <span className="pc-handle">@{(p.author_handle || "unknown").replace("@", "")}</span>
                <span className="pc-platform">{p.platform}</span>
                <span className="pc-time">{ago(p.posted_at)}</span>
                {p.underplayed != null && p.underplayed > 1.2 && (
                  <span className="pc-alpha" title="underplayed — engagement vs. the author's follower base. >1 = punching above weight = alpha">
                    ↑ {p.underplayed >= 10 ? Math.round(p.underplayed) : p.underplayed.toFixed(1)}× exp
                  </span>
                )}
                <span className="pc-grav" title="gravity — how heavy this post is right now">
                  ◆ {p.gravity ?? "—"}
                </span>
              </div>
              <div className="pc-body">{p.body}</div>
              <div className="pc-foot">
                <span>{fmt(p.metrics?.views ?? p.reach ?? 0)} views</span>
                <span>{fmt(p.metrics?.likes ?? 0)} likes</span>
                <span>{fmt(p.metrics?.replies ?? 0)} replies</span>
                <span>{fmt(p.metrics?.reposts ?? 0)} reposts</span>
                <span className={`pc-vel ${velClass(p.velocity)}`}>↗ {velLabel(p.velocity)}</span>
              </div>
            </a>
          ))}
        </div>
      )}

      <div className="posts-toolbar">
        <span className="pt-count mono">{posts.length} posts</span>
        <div className="pt-orders">
          {ORDERS.map((o) => (
            <button key={o.id} className={order === o.id ? "on" : ""} onClick={() => setOrder(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
