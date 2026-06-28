"use client";
import React from "react";
import type { ReportObject } from "@/lib/types";

const SCOPE_LABEL: Record<string, string> = {
  companies: "Companies",
  deals: "Deal-flow",
  gossip: "Gossip",
  chatter: "Chatter",
  general: "Findings",
};

export default function FindingsReport({ report }: { report: ReportObject | null }) {
  if (!report) {
    return (
      <div className="placeholder">
        <div className="big">No report yet</div>
        <div className="mono">run a Companies / Deals / Gossip / Chatter scope to build one</div>
      </div>
    );
  }
  return (
    <div className="fr-wrap">
      <div className="fr-head">
        <div className="fr-scope mono">{SCOPE_LABEL[report.scope] || report.scope}</div>
        <h2 className="fr-title">{report.title}</h2>
        {report.summary && <div className="fr-summary">{report.summary}</div>}
      </div>
      <div className="fr-items">
        {(report.items || []).map((it, i) => (
          <div key={i} className="fr-item">
            <div className="fr-num mono">{String(i + 1).padStart(2, "0")}</div>
            <div className="fr-body">
              <div className="fr-it-head">
                <span className="fr-headline">{it.headline}</span>
                {it.tags?.map((t, j) => (
                  <span key={j} className="fr-tag mono">{t}</span>
                ))}
              </div>
              <div className="fr-detail">{it.detail}</div>
              {it.sources?.length > 0 && (
                <div className="fr-sources">
                  {it.sources.map((s, j) => (
                    <span key={j} className="fr-src mono">
                      {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.handle}</a> : s.handle}
                      {s.metric ? <span className="fr-met"> · {s.metric}</span> : null}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
