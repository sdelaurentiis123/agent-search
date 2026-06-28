// =============================================================================
// Importance scoring — deterministic, defensible, proprietary.
//
// The seam (from SCORING.md): RELEVANCE is semantic (the gate decides what's IN);
// IMPORTANCE is arithmetic (these functions rank what matters among the relevant).
// Never rank relevance with a number; never roll these into one "deal score".
// =============================================================================

const GRAVITY_ALPHA = 0.3;

// GRAVITY — how heavy is this post right now. Absolute (no batch normalization),
// interactions-led, reach as a secondary multiplier. Comparable across runs.
//   gravity = log10(1+engagement) * (1 + 0.3*log10(1+reach))
export function gravityOf(engagement: number | string, reach: number | string): number {
  const e = Math.log10(1 + Number(engagement || 0));
  const r = Math.log10(1 + Number(reach || 0));
  return Math.round(e * (1 + GRAVITY_ALPHA * r) * 100) / 100;
}

// VELOCITY — how fast it's moving. The predictive one. With a real observation
// series this is Δengagement/Δt; with a single observation we proxy with
// engagement / age_hours ("fresh-and-hot" vs "old-and-settled").
export function velocityOf(engagement: number | string, postedAt: string | null | undefined): number | null {
  if (!postedAt) return null;
  const ageH = Math.max((Date.now() - new Date(postedAt).getTime()) / 3_600_000, 1);
  return Math.round((Number(engagement || 0) / ageH) * 100) / 100;
}

// VELOCITY from two real observations (used once the corpus has a trajectory).
export function velocityBetween(prevEng: number, prevAt: string, curEng: number, curAt: string): number | null {
  const dt = (new Date(curAt).getTime() - new Date(prevAt).getTime()) / 3_600_000;
  if (dt <= 0) return null;
  return Math.round(((curEng - prevEng) / dt) * 100) / 100;
}

// UNDERPLAYED — engagement relative to what the author's audience predicts.
// >1 = punching above account weight (organic spread, worth attention);
// <1 = a big account's routine post (high raw engagement, low signal).
export function underplayedOf(engagement: number, authorFollowers: number | null | undefined): number | null {
  if (!authorFollowers || authorFollowers <= 0) return null;
  // crude per-platform baseline: expected engagement ~ 0.5% of followers.
  const expected = Math.max(authorFollowers * 0.005, 1);
  return Math.round((engagement / expected) * 100) / 100;
}

export function velocityLabel(v: number | null | undefined): "accelerating" | "steady" | "fading" {
  if (v == null) return "steady";
  if (v > 200) return "accelerating";
  if (v < 20) return "fading";
  return "steady";
}
