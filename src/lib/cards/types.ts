export type CardKind =
  | "profile"
  | "recap"
  | "calendar"
  | "announcement"
  | "performance"
  | "leaderboard"
  | "commission"
  | "price"
  | "loyalty"
  | "owner"
  | "result";

export type SampleFlag = { sample: boolean };

export type ProfileCardData = SampleFlag & {
  name: string;
  level: number;
  badge: string;
  strength: string;
  referralRank: string;
  referrals: number;
  lessons: number;
};

export type RecapCardData = SampleFlag & {
  title: string;
  alerts: number;
  lessons: number;
  referrals: number;
  decidedSignals: number;
  wins: number | null;
  streak: number | null;
  note: string;
};

export type CalendarCardData = SampleFlag & {
  monthLabel: string;
  year: number;
  monthIndex: number;
  highlightDay: number;
  session: string;
  events: Array<{ time: string; title: string; importance: string }>;
};

export type AnnouncementCardData = SampleFlag & {
  eyebrow: string;
  headline: string;
  detail: string;
};

export type PerformanceCardData = SampleFlag & {
  period: "24H" | "7D" | "30D";
  headline: string;
  changeLabel: string;
  positive: boolean | null;
  points: number[];
  note: string;
};

export type LeaderboardCardData = SampleFlag & {
  title: string;
  rows: Array<{ rank: number; name: string; value: string }>;
  note: string;
};

export type CommissionCardData = SampleFlag & {
  amountLabel: string;
  caption: string;
  note: string;
};

export type PriceCardData = SampleFlag & {
  symbol: string;
  mid: string;
  bid: string;
  ask: string;
  changeLabel: string;
  positive: boolean | null;
  source: string;
  timestamp: string;
  points: number[];
};

export type LoyaltyCardData = SampleFlag & {
  name: string;
  level: number;
  status: string;
  referrals: number;
};

export type OwnerCardData = SampleFlag & {
  users: string;
  signals: string;
  quotes: string;
  killSwitch: string;
  lastHealth: string;
};

export type ResultCardData = SampleFlag & {
  outcome: "TP" | "SL" | "NONE";
  symbol: string;
  direction: string;
  entry: string;
  exit: string;
  moveLabel: string;
  timestamp: string;
  signalId: string;
};
