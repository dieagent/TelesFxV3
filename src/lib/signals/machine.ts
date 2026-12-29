import type { SignalState } from "@/lib/signals/lifecycle";

export const SIGNAL_STATES: SignalState[] = [
  "DRAFT",
  "VALIDATING",
  "PENDING_APPROVAL",
  "PENDING_ENTRY",
  "ACTIVE",
  "TP1_HIT",
  "TP2_HIT",
  "TP3_HIT",
  "BREAK_EVEN",
  "STOP_LOSS_HIT",
  "CLOSED",
  "EXPIRED",
  "CANCELLED",
  "INVALIDATED",
  "AMBIGUOUS",
];

const ALLOWED: Record<SignalState, SignalState[]> = {
  DRAFT: ["VALIDATING", "PENDING_APPROVAL", "CANCELLED"],
  VALIDATING: ["PENDING_APPROVAL", "PENDING_ENTRY", "CANCELLED", "INVALIDATED"],
  PENDING_APPROVAL: ["PENDING_ENTRY", "CANCELLED", "DRAFT"],
  PENDING_ENTRY: ["ACTIVE", "EXPIRED", "CANCELLED", "INVALIDATED", "AMBIGUOUS"],
  ACTIVE: ["TP1_HIT", "STOP_LOSS_HIT", "BREAK_EVEN", "AMBIGUOUS", "CANCELLED", "INVALIDATED", "CLOSED"],
  TP1_HIT: ["TP2_HIT", "STOP_LOSS_HIT", "BREAK_EVEN", "AMBIGUOUS", "CLOSED"],
  TP2_HIT: ["TP3_HIT", "STOP_LOSS_HIT", "BREAK_EVEN", "AMBIGUOUS", "CLOSED"],
  TP3_HIT: ["CLOSED"],
  BREAK_EVEN: ["TP2_HIT", "TP3_HIT", "STOP_LOSS_HIT", "CLOSED", "AMBIGUOUS"],
  STOP_LOSS_HIT: ["CLOSED"],
  CLOSED: [],
  EXPIRED: [],
  CANCELLED: [],
  INVALIDATED: [],
  AMBIGUOUS: ["CLOSED", "CANCELLED", "STOP_LOSS_HIT", "TP1_HIT", "TP2_HIT", "TP3_HIT", "BREAK_EVEN"],
};

export const TERMINAL_STATES: SignalState[] = ["CLOSED", "EXPIRED", "CANCELLED", "INVALIDATED", "STOP_LOSS_HIT"];

export function canTransition(from: SignalState, to: SignalState): boolean {
  if (from === to) return true;
  return ALLOWED[from]?.includes(to) ?? false;
}

export function assertTransition(from: SignalState, to: SignalState): void {
  if (!canTransition(from, to)) {
    throw new Error(`illegal signal transition ${from} -> ${to}`);
  }
}

export function isTerminal(status: SignalState): boolean {
  return TERMINAL_STATES.includes(status);
}

export function isMonitorable(status: SignalState): boolean {
  return ["PENDING_ENTRY", "ACTIVE", "TP1_HIT", "TP2_HIT", "BREAK_EVEN"].includes(status);
}
