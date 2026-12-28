import { readFileSync } from "node:fs";
import path from "node:path";
import type { CopyCatalog, CopyTemplate } from "@/lib/copy/types";

let cached: CopyCatalog | null = null;
let byKey: Map<string, CopyTemplate> | null = null;

export function loadCopyCatalog(): CopyCatalog {
  if (cached) return cached;
  const file = path.join(process.cwd(), "content/copy/messages.en.json");
  cached = JSON.parse(readFileSync(file, "utf8")) as CopyCatalog;
  byKey = new Map(cached.messages.map((message) => [message.key, message]));
  return cached;
}

export function defaultCopyTemplate(key: string): CopyTemplate | null {
  loadCopyCatalog();
  return byKey?.get(key) ?? null;
}

export function copyKeys(): string[] {
  return loadCopyCatalog().messages.map((message) => message.key);
}

export const LIST_FRAGMENTS: Record<string, string> = {
  event_rows: "calendar.row_template",
  news_rows: "news.row_template",
  signal_rows: "signal.row_template",
  leaderboard_rows: "leaderboard.row_template",
  alert_rows: "alerts.row_template",
  plan_rows: "vip.plan_row",
  payment_rows: "payment.row_template",
  commission_rows: "referral.row_template",
};

export const LONG_TEXT_KEYS = new Set([
  "terms_text",
  "lesson_body",
  "news_summary",
  "brief_text",
  "analysis_note",
  "structure_notes",
  "event_description",
  "referral_terms_text",
  "signal_timeline",
  "invalidation_note",
]);
