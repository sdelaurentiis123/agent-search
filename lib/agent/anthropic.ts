// Lazy Anthropic client. Only constructed in live mode.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config";

let _client: Anthropic | null = null;
let _key = "";
export function anthropic(): Anthropic {
  // recreate if the key changed at runtime (Keys panel) so no restart is needed
  if (!_client || _key !== config.anthropicKey) {
    _key = config.anthropicKey;
    _client = new Anthropic({ apiKey: _key });
  }
  return _client;
}

// Rough token pricing (USD per token) for the cost ledger. Update as needed.
const PRICING: Record<string, { in: number; out: number }> = {
  "claude-sonnet-4-6": { in: 3 / 1e6, out: 15 / 1e6 },
  "claude-haiku-4-5": { in: 0.8 / 1e6, out: 4 / 1e6 },
};
export function costOf(model: string, inTok: number, outTok: number): number {
  const p = PRICING[model] || PRICING["claude-sonnet-4-6"];
  return inTok * p.in + outTok * p.out;
}
