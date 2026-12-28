export type Direction = "LONG" | "SHORT";

export type SignalDraft = {
  direction: Direction;
  entry: number;
  stopLoss: number;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
};

export type ValidationInput = {
  draft: SignalDraft;
  rewardRisk: number | null;
  minRewardRisk: number;
  spread: number | null;
  maxSpread: number;
  stale: boolean;
  candleIssues: string[];
  killSwitch: boolean;
  openSignals: number;
  maxConcurrent: number;
  duplicate: boolean;
};

export type ValidationResult = {
  status: "APPROVED" | "REJECTED" | "NEEDS_REVIEW";
  reasons: string[];
  rewardRisk: number | null;
};

export function rewardRisk(draft: SignalDraft): number | null {
  if (draft.tp1 === null) return null;
  const risk = Math.abs(draft.entry - draft.stopLoss);
  if (risk === 0) return null;
  return Math.abs(draft.tp1 - draft.entry) / risk;
}

export function levelsOrdered(draft: SignalDraft): boolean {
  const targets = [draft.tp1, draft.tp2, draft.tp3].filter((value): value is number => value !== null);
  if (draft.direction === "LONG") {
    if (!(draft.stopLoss < draft.entry)) return false;
    if (targets.some((target) => target <= draft.entry)) return false;
    for (let i = 1; i < targets.length; i += 1) if (targets[i] <= targets[i - 1]) return false;
    return true;
  }
  if (!(draft.stopLoss > draft.entry)) return false;
  if (targets.some((target) => target >= draft.entry)) return false;
  for (let i = 1; i < targets.length; i += 1) if (targets[i] >= targets[i - 1]) return false;
  return true;
}

export function validateSignal(input: ValidationInput): ValidationResult {
  const reasons: string[] = [];
  const rr = input.rewardRisk ?? rewardRisk(input.draft);
  if (input.killSwitch) reasons.push("kill switch is on");
  if (input.stale) reasons.push("market data is stale");
  if (input.candleIssues.length) reasons.push(...input.candleIssues);
  if (!levelsOrdered(input.draft)) reasons.push("entry, stop, and targets are not ordered for the direction");
  if (rr === null || rr < input.minRewardRisk) reasons.push("reward/risk is below the configured minimum");
  if (input.spread !== null && input.spread > input.maxSpread) reasons.push("spread is above the configured limit");
  if (input.duplicate) reasons.push("duplicate or overlapping signal");
  if (input.openSignals >= input.maxConcurrent) reasons.push("maximum concurrent signals reached");
  if (reasons.length === 0) return { status: "APPROVED", reasons, rewardRisk: rr };
  const reviewOnly = reasons.every((reason) => reason.startsWith("gap ") || reason.includes("disagree"));
  return { status: reviewOnly ? "NEEDS_REVIEW" : "REJECTED", reasons, rewardRisk: rr };
}
