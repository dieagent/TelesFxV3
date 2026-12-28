import type {
  AnnouncementCardData,
  CalendarCardData,
  CommissionCardData,
  LeaderboardCardData,
  LoyaltyCardData,
  OwnerCardData,
  PerformanceCardData,
  PriceCardData,
  ProfileCardData,
  RecapCardData,
  ResultCardData,
} from "@/lib/cards/types";

const samplePoints = [3590, 3594, 3588, 3602, 3597, 3608, 3601, 3612, 3606, 3599, 3604, 3610];

export const sampleProfile: ProfileCardData = {
  sample: true,
  name: "Sample Member",
  level: 3,
  badge: "Desk",
  strength: "Academy",
  referralRank: "Unranked",
  referrals: 0,
  lessons: 1,
};

export const sampleRecap: RecapCardData = {
  sample: true,
  title: "SUMMARY",
  alerts: 0,
  lessons: 1,
  referrals: 0,
  decidedSignals: 0,
  wins: null,
  streak: null,
  note: "Sample preview. Live recaps use stored rows only.",
};

export const sampleCalendar: CalendarCardData = {
  sample: true,
  monthLabel: "Dec 2026",
  year: 2026,
  monthIndex: 11,
  highlightDay: 28,
  session: "New York",
  events: [{ time: "14:45 UTC", title: "Sample calendar row", importance: "high" }],
};

export const sampleAnnouncement: AnnouncementCardData = {
  sample: true,
  eyebrow: "DESK NOTE",
  headline: "XAUUSD",
  detail: "Sample announcement card. Live milestones use stored records.",
};

export const samplePerformance: PerformanceCardData = {
  sample: true,
  period: "7D",
  headline: "Sample mid",
  changeLabel: "Sample series",
  positive: true,
  points: samplePoints,
  note: "Sample preview series. Not a live quote history.",
};

export const sampleLeaderboard: LeaderboardCardData = {
  sample: true,
  title: "Referral board",
  rows: [
    { rank: 1, name: "Sample A", value: "0 joins" },
    { rank: 2, name: "Sample B", value: "0 joins" },
  ],
  note: "Sample preview. Live ranks use verified attributions only.",
};

export const sampleCommission: CommissionCardData = {
  sample: true,
  amountLabel: "No payout",
  caption: "Verified commission paid",
  note: "Sample preview. Live cards show recorded payouts only.",
};

export const samplePrice: PriceCardData = {
  sample: true,
  symbol: "XAUUSD",
  mid: "Sample",
  bid: "Sample",
  ask: "Sample",
  changeLabel: "Sample",
  positive: true,
  source: "sample preview",
  timestamp: "sample",
  points: samplePoints,
};

export const sampleLoyalty: LoyaltyCardData = {
  sample: true,
  name: "Desk Fox",
  level: 1,
  status: "New",
  referrals: 0,
};

export const sampleOwner: OwnerCardData = {
  sample: true,
  users: "0",
  signals: "0",
  quotes: "0",
  killSwitch: "OFF",
  lastHealth: "Sample preview. Live owner cards read stored health rows.",
};

export const sampleResultWin: ResultCardData = {
  sample: true,
  outcome: "TP",
  symbol: "XAUUSD",
  direction: "LONG",
  entry: "Sample",
  exit: "Sample",
  moveLabel: "TP",
  timestamp: "sample",
  signalId: "SAMPLE",
};

export const sampleResultLoss: ResultCardData = {
  sample: true,
  outcome: "SL",
  symbol: "XAUUSD",
  direction: "SHORT",
  entry: "Sample",
  exit: "Sample",
  moveLabel: "SL",
  timestamp: "sample",
  signalId: "SAMPLE",
};
