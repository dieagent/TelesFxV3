const NUMBER = /-?\d+(?:\.\d+)?/g;

export const AI_SYSTEM_RULES = [
  "You are the TELES FX desk assistant.",
  "Explain only the facts provided in the prompt or returned by tools.",
  "Never invent prices, entries, stops, targets, win rates, revenue, member counts, or commissions.",
  "Never change or calculate entry, stop-loss, take-profit, or risk numbers.",
  "If a figure is missing, say it is unavailable.",
  "Do not give guaranteed-profit claims or execute trades.",
].join(" ");

export function extractNumbers(text: string): string[] {
  return text.match(NUMBER) ?? [];
}

export function unexplainedNumbers(answer: string, allowedCorpus: string): string[] {
  const allowed = new Set(extractNumbers(allowedCorpus));
  return extractNumbers(answer).filter((value) => !allowed.has(value) && !allowed.has(String(Number(value))));
}

export function commentaryNeedsReview(answer: string, evidence: string): boolean {
  return unexplainedNumbers(answer, evidence).length > 0;
}
