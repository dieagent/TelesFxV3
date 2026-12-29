import { formatGoldPrice } from "@/lib/format/price";

export type LiveProgressInput = {
  direction: "LONG" | "SHORT";
  entry: number;
  stop: number;
  tp1: number;
  tp2?: number | null;
  tp3?: number | null;
  price: number;
  status?: string;
  pipSize?: number;
  digits?: number;
  width?: number;
};

export type LiveProgress = {
  bar: string;
  pctFromStop: number;
  pctToNext: number;
  pipsFromEntry: number;
  pipsToNext: number;
  nextTargetLabel: string;
  nextTargetPrice: string;
  nowPrice: string;
  entryPrice: string;
  stopPrice: string;
  tp1Price: string;
  tp2Price: string;
  tp3Price: string;
  zone: "toward_stop" | "at_entry" | "toward_tp1" | "toward_tp2" | "toward_tp3" | "beyond_tp3" | "beyond_stop";
  closed: boolean;
};

const FILLED = "▓";
const EMPTY = "░";
const CLOSED_TARGET = new Set(["TP3_HIT", "CLOSED"]);
const CLOSED_STOP = new Set(["STOP_LOSS_HIT"]);
const CLOSED_OTHER = new Set(["EXPIRED", "CANCELLED", "INVALIDATED", "AMBIGUOUS"]);
const ZONE_COPY: Record<LiveProgress["zone"], string> = {
  toward_stop: "toward stop",
  at_entry: "at entry",
  toward_tp1: "toward TP1",
  toward_tp2: "toward TP2",
  toward_tp3: "toward TP3",
  beyond_tp3: "beyond TP3",
  beyond_stop: "beyond stop",
};

type Milestone = { key: "sl" | "entry" | "tp1" | "tp2" | "tp3"; price: number };

function finite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function levelPrice(value: number | null | undefined, digits?: number): string {
  if (digits !== undefined && finite(value)) return value.toFixed(digits);
  return formatGoldPrice(value) ?? "price unavailable";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function signedAxis(price: number, direction: "LONG" | "SHORT"): number {
  return direction === "LONG" ? price : -price;
}

function reached(price: number, level: number, direction: "LONG" | "SHORT"): boolean {
  return direction === "LONG" ? price >= level : price <= level;
}

function throughStop(price: number, stop: number, direction: "LONG" | "SHORT"): boolean {
  return direction === "LONG" ? price < stop : price > stop;
}

function atStop(price: number, stop: number, direction: "LONG" | "SHORT"): boolean {
  return direction === "LONG" ? price <= stop : price >= stop;
}

function pipsBetween(from: number, to: number, pipSize: number): number {
  return Math.abs(to - from) / pipSize;
}

function signedPipsFromEntry(direction: "LONG" | "SHORT", entry: number, price: number, pipSize: number): number {
  const move = direction === "LONG" ? price - entry : entry - price;
  return round1(move / pipSize);
}

function formatSignedPips(value: number): string {
  const rounded = round1(value);
  const body = Math.abs(rounded).toFixed(1);
  if (rounded > 0) return `+${body}`;
  if (rounded < 0) return `-${body}`;
  return `+${body}`;
}

function formatAbsPips(value: number): string {
  return Math.abs(round1(value)).toFixed(1);
}

function formatPct(value: number): string {
  return `${Math.round(clamp(value, 0, 100))}%`;
}

function optionalTarget(value: number | null | undefined): number | null {
  return finite(value) ? value : null;
}

function milestones(input: {
  stop: number;
  entry: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
}): Milestone[] {
  const rows: Milestone[] = [
    { key: "sl", price: input.stop },
    { key: "entry", price: input.entry },
    { key: "tp1", price: input.tp1 },
  ];
  if (input.tp2 !== null) rows.push({ key: "tp2", price: input.tp2 });
  if (input.tp3 !== null) rows.push({ key: "tp3", price: input.tp3 });
  return rows;
}

function lastTargetPrice(tp1: number, tp2: number | null, tp3: number | null): number {
  if (tp3 !== null) return tp3;
  if (tp2 !== null) return tp2;
  return tp1;
}

function allocateWidths(distances: number[], width: number): number[] {
  const count = distances.length;
  if (count === 0) return [];
  const usable = Math.max(width, count);
  const safe = distances.map((distance) => (distance > 0 ? distance : 1e-9));
  const total = safe.reduce((sum, distance) => sum + distance, 0);
  const raw = safe.map((distance) => (distance / total) * usable);
  const widths = raw.map((value) => Math.max(1, Math.floor(value)));
  let used = widths.reduce((sum, value) => sum + value, 0);
  const remainders = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);
  let cursor = 0;
  while (used < usable) {
    widths[remainders[cursor % count].index] += 1;
    used += 1;
    cursor += 1;
  }
  while (used > usable) {
    let trimmed = false;
    for (let i = count - 1; i >= 0; i -= 1) {
      if (widths[i] > 1) {
        widths[i] -= 1;
        used -= 1;
        trimmed = true;
        if (used === usable) break;
      }
    }
    if (!trimmed) break;
  }
  return widths;
}

function markerFor(key: Milestone["key"]): string {
  if (key === "sl") return "{e:sl}";
  if (key === "entry") return "{e:gold}";
  return "{e:tp}";
}

function renderBar(input: {
  direction: "LONG" | "SHORT";
  price: number;
  points: Milestone[];
  width: number;
}): string {
  const { direction, price, points, width } = input;
  if (points.length < 2) return `${markerFor("sl")} ${EMPTY.repeat(Math.max(1, width))} ${markerFor("tp1")}`;
  const distances = points.slice(1).map((point, index) => Math.abs(point.price - points[index].price));
  const widths = allocateWidths(distances, width);
  const parts: string[] = [markerFor(points[0].key)];
  for (let i = 0; i < widths.length; i += 1) {
    const start = signedAxis(points[i].price, direction);
    const end = signedAxis(points[i + 1].price, direction);
    const now = signedAxis(price, direction);
    const span = end - start;
    const segWidth = widths[i];
    let filled = 0;
    if (span <= 0) {
      filled = now >= end ? segWidth : 0;
    } else if (now >= end) {
      filled = segWidth;
    } else if (now > start) {
      filled = Math.round(((now - start) / span) * segWidth);
    }
    filled = clamp(filled, 0, segWidth);
    parts.push(`${FILLED.repeat(filled)}${EMPTY.repeat(segWidth - filled)}`);
    parts.push(markerFor(points[i + 1].key));
  }
  return parts.join(" ");
}

function pctAlong(from: number, to: number, price: number, direction: "LONG" | "SHORT"): number {
  const start = signedAxis(from, direction);
  const end = signedAxis(to, direction);
  const now = signedAxis(price, direction);
  const span = end - start;
  if (span === 0) return now >= end ? 100 : 0;
  return clamp(((now - start) / span) * 100, 0, 100);
}

function zoneFor(input: {
  direction: "LONG" | "SHORT";
  price: number;
  entry: number;
  stop: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
  pipSize: number;
}): LiveProgress["zone"] {
  const { direction, price, entry, stop, tp1, tp2, tp3, pipSize } = input;
  if (throughStop(price, stop, direction)) return "beyond_stop";
  if (atStop(price, stop, direction)) return "toward_stop";
  const last = lastTargetPrice(tp1, tp2, tp3);
  if (reached(price, last, direction)) return "beyond_tp3";
  if (Math.abs(price - entry) <= pipSize / 2) return "at_entry";
  if (!reached(price, entry, direction)) return "toward_stop";
  if (!reached(price, tp1, direction)) return "toward_tp1";
  if (tp2 !== null && !reached(price, tp2, direction)) return "toward_tp2";
  if (tp3 !== null && !reached(price, tp3, direction)) return "toward_tp3";
  if (tp2 === null && tp3 !== null && !reached(price, tp3, direction)) return "toward_tp3";
  return "beyond_tp3";
}

function nextFromStatus(
  status: string | undefined,
  tp2: number | null,
  tp3: number | null,
): { label: string; price: number | null } | null {
  if (status === "TP2_HIT") {
    if (tp3 !== null) return { label: "TP3", price: tp3 };
    return { label: "target reached", price: null };
  }
  if (status === "TP1_HIT" || status === "BREAK_EVEN") {
    if (tp2 !== null) return { label: "TP2", price: tp2 };
    if (tp3 !== null) return { label: "TP3", price: tp3 };
    return { label: "target reached", price: null };
  }
  return null;
}

function nextFromPrice(input: {
  direction: "LONG" | "SHORT";
  price: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
}): { label: string; price: number | null } {
  if (!reached(input.price, input.tp1, input.direction)) return { label: "TP1", price: input.tp1 };
  if (input.tp2 !== null && !reached(input.price, input.tp2, input.direction)) return { label: "TP2", price: input.tp2 };
  if (input.tp3 !== null && !reached(input.price, input.tp3, input.direction)) return { label: "TP3", price: input.tp3 };
  if (input.tp2 === null && input.tp3 !== null && !reached(input.price, input.tp3, input.direction)) {
    return { label: "TP3", price: input.tp3 };
  }
  return { label: "target reached", price: null };
}

function previousMilestone(input: {
  nextLabel: string;
  entry: number;
  stop: number;
  tp1: number;
  tp2: number | null;
}): number {
  if (input.nextLabel === "stop") return input.entry;
  if (input.nextLabel === "TP1") return input.entry;
  if (input.nextLabel === "TP2") return input.tp1;
  if (input.nextLabel === "TP3") return input.tp2 ?? input.tp1;
  return input.tp1;
}

export function computeLiveProgress(input: LiveProgressInput): LiveProgress {
  const direction = input.direction === "SHORT" ? "SHORT" : "LONG";
  const pipSize = finite(input.pipSize) && input.pipSize > 0 ? input.pipSize : 0.1;
  const width = finite(input.width) && input.width > 0 ? Math.round(input.width) : 12;
  const entry = finite(input.entry) ? input.entry : 0;
  const stop = finite(input.stop) ? input.stop : entry;
  const tp1 = finite(input.tp1) ? input.tp1 : entry;
  const tp2 = optionalTarget(input.tp2);
  const tp3 = optionalTarget(input.tp3);
  const price = finite(input.price) ? input.price : entry;
  const status = typeof input.status === "string" ? input.status : undefined;
  const last = lastTargetPrice(tp1, tp2, tp3);
  const points = milestones({ stop, entry, tp1, tp2, tp3 });

  const closedStop = Boolean(status && CLOSED_STOP.has(status));
  const closedTarget = Boolean(status && CLOSED_TARGET.has(status));
  const closedOther = Boolean(status && CLOSED_OTHER.has(status));
  const closed = closedStop || closedTarget || closedOther;
  const hitStop = closedStop || atStop(price, stop, direction);

  let nextTargetLabel = "TP1";
  let nextLevel: number | null = tp1;
  let nextTargetPrice = levelPrice(tp1, input.digits);

  if (closedStop || (!closed && hitStop)) {
    nextTargetLabel = "stop";
    nextLevel = stop;
    nextTargetPrice = closedStop ? "stop reached" : levelPrice(stop, input.digits);
  } else if (closedTarget) {
    nextTargetLabel = "target reached";
    nextLevel = last;
    nextTargetPrice = "all targets reached";
  } else if (closedOther) {
    nextTargetLabel = "target reached";
    nextLevel = last;
    nextTargetPrice = "trade closed";
  } else {
    const fromStatus = nextFromStatus(status, tp2, tp3);
    const next = fromStatus ?? nextFromPrice({ direction, price, tp1, tp2, tp3 });
    nextTargetLabel = next.label;
    nextLevel = next.price;
    nextTargetPrice = next.price === null ? "all targets reached" : levelPrice(next.price, input.digits);
  }

  const pctFromStop = Math.round(pctAlong(stop, last, price, direction));
  let pctToNext = 100;
  if (nextLevel !== null && nextTargetLabel !== "target reached") {
    const previous = previousMilestone({ nextLabel: nextTargetLabel, entry, stop, tp1, tp2 });
    pctToNext = Math.round(pctAlong(previous, nextLevel, price, direction));
  } else if (hitStop && !closedTarget) {
    pctToNext = Math.round(pctAlong(entry, stop, price, direction));
  }

  const pipsFromEntry = signedPipsFromEntry(direction, entry, price, pipSize);
  let pipsToNext = 0;
  if (nextLevel !== null && nextTargetLabel !== "target reached") {
    const remaining = direction === "LONG" ? nextLevel - price : price - nextLevel;
    pipsToNext = remaining <= 0 ? 0 : round1(remaining / pipSize);
    if (nextTargetLabel === "stop") {
      pipsToNext = round1(pipsBetween(price, stop, pipSize));
      if (throughStop(price, stop, direction) || closedStop) pipsToNext = 0;
    }
  }

  return {
    bar: renderBar({ direction, price, points, width }),
    pctFromStop,
    pctToNext,
    pipsFromEntry,
    pipsToNext,
    nextTargetLabel,
    nextTargetPrice,
    nowPrice: levelPrice(input.price, input.digits),
    entryPrice: levelPrice(input.entry, input.digits),
    stopPrice: levelPrice(input.stop, input.digits),
    tp1Price: levelPrice(input.tp1, input.digits),
    tp2Price: tp2 === null ? "no second target" : levelPrice(tp2, input.digits),
    tp3Price: tp3 === null ? "no third target" : levelPrice(tp3, input.digits),
    zone: zoneFor({ direction, price, entry, stop, tp1, tp2, tp3, pipSize }),
    closed,
  };
}

export function liveProgressCopyValues(progress: LiveProgress): Record<string, string> {
  return {
    progress_bar: progress.bar || `${"{e:sl}"} ${EMPTY.repeat(12)} ${"{e:tp}"}`,
    pct_from_stop: formatPct(progress.pctFromStop),
    pct_to_next: formatPct(progress.pctToNext),
    pips_from_entry: formatSignedPips(progress.pipsFromEntry),
    pips_to_next: formatAbsPips(progress.pipsToNext),
    next_target: progress.nextTargetLabel || "TP1",
    next_target_price: progress.nextTargetPrice || "price unavailable",
    now_price: progress.nowPrice || "price unavailable",
    progress_zone: ZONE_COPY[progress.zone] ?? "toward TP1",
    tp2: progress.tp2Price || "no second target",
    tp3: progress.tp3Price || "no third target",
  };
}

export function liveProgressFallbackHtml(progress: LiveProgress): string {
  const values = liveProgressCopyValues(progress);
  return `<p><code>${values.progress_bar}</code> ${values.pct_to_next} to ${values.next_target} · ${values.pips_from_entry} pips from entry · now ${values.now_price}</p>`;
}
