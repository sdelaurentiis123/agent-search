"use client";
import React, { useEffect, useRef, useState, useCallback } from "react";
import type { Entity, EntityType, ReportObject } from "@/lib/types";
import PostsPanel from "./PostsPanel";
import FindingsReport from "./FindingsReport";

type FeedItem =
  | { kind: "user"; text: string }
  | { kind: "agent"; text: string }
  | { kind: "tool"; seq: number; tool: string; args: any; summary?: string; severity?: string };

type Scope = { id: string; label: string; hint: string };
const SCOPES: Scope[] = [
  { id: "companies", label: "Companies", hint: "find the up-and-coming companies/startups" },
  { id: "deals", label: "Deals", hint: "funding rounds, raises, M&A" },
  { id: "gossip", label: "Gossip", hint: "moves, drama, who's vouching" },
  { id: "chatter", label: "Chatter", hint: "themes + sentiment" },
  { id: "ask", label: "Ask", hint: "ask anything" },
];

const TYPES: EntityType[] = ["startup", "founder", "investor", "sector", "fund"];

export default function Studio() {
  const [status, setStatus] = useState<{ demo: boolean; persistence: string; tools: any } | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [working, setWorking] = useState(false);
  const [scope, setScope] = useState("companies");
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [postsRefresh, setPostsRefresh] = useState(0);
  const [report, setReport] = useState<ReportObject | null>(null);
  const [viewerTab, setViewerTab] = useState<"feed" | "report">("feed");
  const [showModal, setShowModal] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);

  const active = entities.find((e) => e.id === activeId) || null;

  const refreshStatus = useCallback(() => {
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    refreshStatus();
    loadEntities();
  }, [refreshStatus]);

  async function loadEntities() {
    const { entities } = await fetch("/api/entities").then((r) => r.json());
    setEntities(entities || []);
    if (!activeId && entities?.length) selectEntity(entities[0]);
  }

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [feed]);

  const selectEntity = useCallback(async (e: Entity) => {
    closeStream();
    setActiveId(e.id);
    setFeed([]);
    setSessionId(null);
    setWorking(false);
    setReport(null);
    setViewerTab("feed");
    setPostsRefresh((n) => n + 1); // PostsPanel reloads this entity's corpus
    // restore the most recent saved report (for the Report tab)
    try {
      const { sessions } = await fetch(`/api/sessions?entityId=${e.id}`).then((r) => r.json());
      if (sessions?.length) {
        const { report } = await fetch(`/api/thread?session=${sessions[0].id}`).then((r) => r.json());
        if (report) setReport(report.report_object);
      }
    } catch {
      /* ignore */
    }
  }, []);

  async function loadReportById(id: string) {
    const { report } = await fetch(`/api/report?id=${id}`).then((r) => r.json());
    if (report) {
      setReport(report.report_object);
      setViewerTab("report");
    }
  }

  function closeStream() {
    esRef.current?.close();
    esRef.current = null;
  }

  function newThread() {
    closeStream();
    setFeed([]);
    setSessionId(null);
    setWorking(false);
  }

  async function run() {
    if (!active || working) return;
    const isFinder = scope !== "ask";
    const steer = input.trim() || (isFinder ? `${SCOPES.find((s) => s.id === scope)?.label} scope — ${active.name}.` : "");
    if (!steer) return;
    setInput("");
    setFeed((f) => [...f, { kind: "user", text: steer }]);
    setWorking(true);

    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityId: active.id, sessionId: sessionId || undefined, harness: scope, steer }),
    }).then((r) => r.json());

    if (res.error) {
      setFeed((f) => [...f, { kind: "agent", text: `Error: ${res.error}` }]);
      setWorking(false);
      return;
    }
    setSessionId(res.sessionId);
    streamJob(res.jobId);
  }

  function streamJob(jobId: string) {
    closeStream();
    const es = new EventSource(`/api/trail?job=${jobId}`);
    esRef.current = es;
    let streaming = false;

    es.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.type === "thought") {
        streaming = true;
        setFeed((f) => [...f, { kind: "agent", text: d.text || "" }]);
      } else if (d.type === "token") {
        setFeed((f) => {
          const last = f[f.length - 1];
          if (streaming && last && last.kind === "agent") {
            const copy = f.slice();
            copy[copy.length - 1] = { kind: "agent", text: last.text + d.text };
            return copy;
          }
          streaming = true;
          return [...f, { kind: "agent", text: d.text }];
        });
      } else if (d.type === "tool_call") {
        streaming = false;
        setFeed((f) => [...f, { kind: "tool", seq: d.seq, tool: d.tool, args: d.args }]);
      } else if (d.type === "tool_result") {
        setFeed((f) => f.map((it) => (it.kind === "tool" && it.seq === d.seq ? { ...it, summary: d.summary, severity: d.severity } : it)));
        if (d.tool === "search_posts" || d.tool === "write_narrative") setPostsRefresh((n) => n + 1);
      } else if (d.type === "report") {
        loadReportById(d.reportId); // saved findings → switch viewer to Report tab
      } else if (d.type === "status") {
        if (d.status === "failed") setFeed((f) => [...f, { kind: "agent", text: `Run failed: ${d.error || "unknown"}` }]);
      } else if (d.type === "done") {
        setWorking(false);
        setPostsRefresh((n) => n + 1);
        closeStream();
      }
    };
    es.onerror = () => {
      setWorking(false);
      closeStream();
    };
  }

  return (
    <>
      {status?.demo && (
        <div className="banner">
          <span className="dot">●</span>
          <span>
            <b>DEMO MODE</b> — scripted run + seeded posts. No keys, no accounts. Paste an <code>ANTHROPIC_API_KEY</code> to talk to the real agent.
          </span>
          <button className="banner-btn" onClick={() => setShowKeys(true)}>+ Add keys</button>
          <span style={{ opacity: 0.7 }}>store: {status.persistence}</span>
        </div>
      )}
      {status && !status.demo && (
        <div className="banner live">
          <span className="dot">●</span>
          <span><b>LIVE</b> — real agent connected.</span>
          <button className="banner-btn" onClick={() => setShowKeys(true)}>Keys</button>
          <span style={{ opacity: 0.7 }}>store: {status.persistence}</span>
        </div>
      )}
      <div className={`app ${status ? "has-banner" : ""}`}>
        {/* ----------------- sidebar ----------------- */}
        <div className="sidebar">
          <div className="brand">
            <h1>Deal<span className="accent">the reference prototype</span></h1>
            <span className="tag">deal-flow</span>
          </div>
          <div className="side-label">Tracked entities</div>
          <div className="ent-list">
            {entities.map((e) => (
              <div key={e.id} className={`ent ${e.id === activeId ? "active" : ""}`} onClick={() => selectEntity(e)}>
                <div className="nm">{e.display_name || e.name}</div>
                <div className="meta">
                  <span className="type-badge">{e.type}</span>
                  <span>·</span>
                  <span>{e.brief?.thesis ? e.brief.thesis.slice(0, 34) + (e.brief.thesis.length > 34 ? "…" : "") : "no thesis"}</span>
                </div>
                <div className="rowact">
                  <button
                    className="iconbtn"
                    title="delete"
                    onClick={async (ev) => {
                      ev.stopPropagation();
                      await fetch(`/api/entities/${e.id}`, { method: "DELETE" });
                      if (activeId === e.id) setActiveId(null);
                      loadEntities();
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button className="addbtn" onClick={() => setShowModal(true)}>+ Track an entity</button>
          <div className="side-foot">
            <span>{status ? (status.demo ? "demo · memory" : `live · ${status.persistence}`) : "…"}</span>
            <button className="keys-link" onClick={() => setShowKeys(true)}>⚙ Keys</button>
          </div>
        </div>

        {/* ----------------- conversation ----------------- */}
        <div className="convo">
          <div className="convo-head">
            <span className="subj">{active ? active.name : "no entity"}</span>
            {working && (
              <span className="working">
                <span className="pdot" /> working…
              </span>
            )}
            <span style={{ marginLeft: "auto" }}>
              {active && (
                <button className="iconbtn" title="new thread" onClick={newThread} style={{ fontSize: 14 }}>
                  ＋
                </button>
              )}
            </span>
          </div>

          <div className="chat" ref={chatRef}>
            {!active && <div className="msg-agent">Track an entity to begin — or pick one of the seeded ones on the left.</div>}
            {active && feed.length === 0 && (
              <div className="msg-agent">
                Tracking <b>{active.name}</b>. Pick a scope below — <b>Companies</b>, <b>Deals</b>, <b>Gossip</b>, or <b>Chatter</b> — and hit enter,
                or switch to <b>Ask</b> to chat. I’ll pull the posts (right pane, <b>Feed</b>) and save a findings list you can toggle to (<b>Report</b>).
              </div>
            )}
            {feed.map((it, i) => {
              if (it.kind === "user") return <div key={i} className="msg-user">{it.text}</div>;
              if (it.kind === "agent") return <div key={i} className="msg-agent">{it.text || "…"}</div>;
              if (it.kind === "tool")
                return (
                  <div key={i} className={`trail-row ${it.severity === "danger" ? "danger" : ""}`}>
                    <span className="seq">{String(it.seq).padStart(2, "0")}</span>
                    <span>
                      <span className="tool">{it.tool}</span>{" "}
                      {it.args && <span className="args">{compactArgs(it.args)}</span>}
                      {it.summary ? <div className="sum">{it.summary}</div> : <span className="spinner" style={{ marginLeft: 6, display: "inline-block", verticalAlign: "middle" }} />}
                    </span>
                  </div>
                );
              return null;
            })}
          </div>

          <div className="composer">
            <div className="depth">
              {SCOPES.map((s) => (
                <button key={s.id} className={scope === s.id ? "on" : ""} title={s.hint} onClick={() => setScope(s.id)}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="row">
              <textarea
                value={input}
                placeholder={active ? (scope === "ask" ? "Ask the agent anything…" : `${SCOPES.find((s) => s.id === scope)?.label} scope — Enter to run, or add a steer…`) : "Track an entity first"}
                disabled={!active || working}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    run();
                  }
                }}
                rows={2}
              />
              <button className={`sendbtn ${working ? "stopbtn" : ""}`} disabled={!active} onClick={working ? () => { closeStream(); setWorking(false); } : run}>
                {working ? "Stop" : "↑"}
              </button>
            </div>
          </div>
        </div>

        {/* ----------------- viewer: Report ⇄ Feed ----------------- */}
        <div className="viewer">
          <div className="viewer-head">
            <div className="vtabs">
              <button className={viewerTab === "report" ? "on" : ""} onClick={() => setViewerTab("report")}>
                Report{report ? ` · ${report.items?.length ?? 0}` : ""}
              </button>
              <button className={viewerTab === "feed" ? "on" : ""} onClick={() => setViewerTab("feed")}>
                Feed
              </button>
            </div>
            <div className="grow" />
            {working && <span className="working"><span className="pdot" /> pulling…</span>}
          </div>
          <div className="viewer-body">
            {viewerTab === "report" ? <FindingsReport report={report} /> : <PostsPanel entityId={activeId} refreshKey={postsRefresh} />}
          </div>
        </div>
      </div>

      {showModal && <NewEntityModal onClose={() => setShowModal(false)} onCreated={(e) => { setShowModal(false); loadEntities().then(() => selectEntity(e)); }} />}
      {showKeys && <KeysModal onClose={() => setShowKeys(false)} onSaved={refreshStatus} />}
    </>
  );
}

function compactArgs(args: any): string {
  if (!args || typeof args !== "object") return "";
  const parts: string[] = [];
  for (const k of ["platform", "query", "lane", "order", "subject", "headline", "account_id", "days"]) {
    if (args[k] != null) parts.push(`${k}=${String(args[k]).slice(0, 28)}`);
  }
  return parts.slice(0, 3).join(" ");
}

function NewEntityModal({ onClose, onCreated }: { onClose: () => void; onCreated: (e: Entity) => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<EntityType>("startup");
  const [thesis, setThesis] = useState("");
  const [handles, setHandles] = useState("");
  const [saving, setSaving] = useState(false);

  async function create() {
    if (!name.trim()) return;
    setSaving(true);
    const { entity } = await fetch("/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        type,
        brief: { thesis: thesis.trim() || undefined, handles: handles.split(",").map((h) => h.trim()).filter(Boolean) },
      }),
    }).then((r) => r.json());
    setSaving(false);
    if (entity) onCreated(entity);
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Track an entity</h3>
        <label>Name / handle</label>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Cursor, @levelsio, AI voice agents…" />
        <label>Type</label>
        <div className="type-row">
          {TYPES.map((t) => (
            <button key={t} className={type === t ? "on" : ""} onClick={() => setType(t)}>
              {t}
            </button>
          ))}
        </div>
        <label>Thesis lens (optional)</label>
        <input value={thesis} onChange={(e) => setThesis(e.target.value)} placeholder="pre-seed dev-tools, technical founders, bottoms-up" />
        <label>Known X handles (comma-separated, optional)</label>
        <input value={handles} onChange={(e) => setHandles(e.target.value)} placeholder="@velo_dev, @paigedraper" />
        <div className="modal-actions">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={saving || !name.trim()}>
            {saving ? "…" : "Track"}
          </button>
        </div>
      </div>
    </div>
  );
}

const KEY_FIELDS: { key: string; label: string; hint: string; primary?: boolean }[] = [
  { key: "ANTHROPIC_API_KEY", label: "Anthropic API key", hint: "the brain — flips out of demo into the real agent", primary: true },
  { key: "RAPIDAPI_KEY", label: "RapidAPI key", hint: "live X/Twitter + Reddit (twitter-api45 + reddit3)", primary: true },
  { key: "PERIGON_API_KEY", label: "Perigon key", hint: "news lane (optional)" },
  { key: "BROWSER_USE_API_KEY", label: "browser-use key", hint: "the surf tool — read-only logged-in X browser" },
  { key: "SURF_X_PROFILE_ID", label: "Surf X profile id", hint: "saved logged-in X profile for surf" },
  { key: "GEMINI_API_KEY", label: "Gemini key", hint: "watch video inside tweets" },
  { key: "EXA_API_KEY", label: "Exa key", hint: "web_research" },
];

function KeysModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/keys").then((r) => r.json()).then((d) => setPresent(d.present || {})).catch(() => {});
  }, []);

  async function save() {
    setSaving(true);
    const patch: Record<string, string> = {};
    for (const f of KEY_FIELDS) if (vals[f.key] != null && vals[f.key] !== "") patch[f.key] = vals[f.key].trim();
    await fetch("/api/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }).then((r) => r.json());
    setSaving(false);
    onSaved();
    onClose();
  }

  const isSet = (k: string) =>
    present[k] || (k === "RAPIDAPI_KEY" && present.RAPIDAPI_KEY) || (k === "BROWSER_USE_API_KEY" && present.BROWSER_USE_API_KEY) || (k === "GEMINI_API_KEY" && present.GEMINI_API_KEY) || (k === "EXA_API_KEY" && present.EXA_API_KEY);

  const field = (f: (typeof KEY_FIELDS)[number]) => (
    <div key={f.key}>
      <label>
        {f.label} {isSet(f.key) && <span className="key-set">● set</span>}
      </label>
      <input
        type="password"
        autoComplete="off"
        placeholder={isSet(f.key) ? "•••••••• (leave blank to keep)" : "paste here"}
        value={vals[f.key] || ""}
        onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))}
      />
      <div className="key-hint">{f.hint}</div>
    </div>
  );

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal keys-modal" onClick={(e) => e.stopPropagation()}>
        <h3>API keys</h3>
        <p className="key-note">
          Paste your keys and they take effect immediately — no restart. They live in the server's memory only (gone when you stop <code>npm run dev</code>). For permanence, put them in <code>.env.local</code>.
        </p>
        {KEY_FIELDS.filter((f) => f.primary).map(field)}
        <button className="more-toggle" onClick={() => setShowMore((s) => !s)}>
          {showMore ? "− fewer" : "+ more tools (news · surf · vision · web)"}
        </button>
        {showMore && KEY_FIELDS.filter((f) => !f.primary).map(field)}
        <div className="modal-actions">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? "…" : "Save keys"}
          </button>
        </div>
      </div>
    </div>
  );
}
