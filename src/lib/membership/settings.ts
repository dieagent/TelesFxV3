import { env } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { asInt, asNumber, jsonbValue } from "@/lib/membership/ids";

export const STARS_SUBSCRIPTION_PERIOD_SECONDS = 2_592_000;
export const STARS_CURRENCY = "XTR";

export type MembershipPlan = {
  id: string | null;
  code: string;
  name: string;
  starsPrice: number | null;
  durationDays: number | null;
  isActive: boolean;
  source: "subscription_plans" | "system_settings" | "env" | "unset";
};

export type CommissionRuleView = {
  id: string | null;
  version: number | null;
  planCode: string | null;
  kind: "percent" | "fixed" | null;
  percent: number | null;
  fixedAmount: number | null;
  holdDays: number | null;
  source: "commission_rules" | "system_settings" | "env" | "unset";
};

export type CommercialSettings = {
  plan: MembershipPlan;
  plans: MembershipPlan[];
  commission: CommissionRuleView;
  minPayoutStars: number | null;
  holdDays: number | null;
  reminderDays: number | null;
  commissionOnRenewals: boolean;
  vipAccessMode: "bot_invoice" | "channel_subscription";
  billingMode: "subscription" | "one_time";
  vipChannelId: string;
  labels: Record<string, string>;
};

const DEFAULT_LABELS: Record<string, string> = {
  membership: "Membership",
  referrals: "Referrals",
  pay: "Pay with Stars",
  subscribe: "Start 30-day subscription",
  invoiceLink: "Open invoice link",
  cancelRenewal: "Cancel auto-renew",
  resumeRenewal: "Resume auto-renew",
  vipInvite: "VIP channel invite",
  requestPayout: "Request payout",
  ownerMembers: "Members",
  ownerRevenue: "Revenue",
  ownerCommissions: "Commissions",
  ownerPayouts: "Payouts",
  grantVip: "Grant VIP",
  revokeVip: "Revoke VIP",
  refund: "Refund Stars",
  back: "Main desk",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  const parsed = jsonbValue(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

function pickNumber(records: Array<Record<string, unknown> | null>, keys: string[]): number | null {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      const parsed = asNumber(record[key]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function pickString(records: Array<Record<string, unknown> | null>, keys: string[]): string | null {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

/** jsonbValue turns the stored "-100…" string into a number, so a chat id can arrive as either. */
function pickChatId(records: Array<Record<string, unknown> | null>, keys: string[]): string | null {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

function pickBoolean(records: Array<Record<string, unknown> | null>, keys: string[], fallback: boolean): boolean {
  for (const record of records) {
    if (!record) continue;
    for (const key of keys) {
      if (typeof record[key] === "boolean") return record[key] as boolean;
    }
  }
  return fallback;
}

async function settingMap(): Promise<Record<string, unknown>> {
  const rows = await sql<{ key: string; value: unknown }>("select key, value from system_settings");
  const map: Record<string, unknown> = {};
  for (const row of rows) map[row.key] = jsonbValue(row.value);
  return map;
}

function nestedRecords(map: Record<string, unknown>): Array<Record<string, unknown> | null> {
  return [
    asRecord(map.pricing),
    asRecord(map.commercial),
    asRecord(map.membership_pricing),
    asRecord(map.membership),
    asRecord(map.vip),
    asRecord(map.commission),
    asRecord(map.payouts),
    map,
  ];
}

function envNumber(name: string): number | null {
  return asNumber(env(name));
}

export function label(settings: CommercialSettings, key: string): string {
  return settings.labels[key] ?? DEFAULT_LABELS[key] ?? key;
}

export async function loadCommercialSettings(): Promise<CommercialSettings> {
  const map = await settingMap();
  const records = nestedRecords(map);
  const labelsRecord =
    asRecord(map.ui_labels) ?? asRecord(map.button_labels) ?? asRecord(map.membership_labels) ?? {};
  const labels = { ...DEFAULT_LABELS };
  for (const [key, value] of Object.entries(labelsRecord ?? {})) {
    if (typeof value === "string" && value.trim()) labels[key] = value.trim();
  }

  const planRows = await sql<{
    id: string;
    code: string;
    name: string;
    stars_price: number | null;
    duration_days: number | null;
    is_active: boolean;
  }>(
    `select id::text, code, name, stars_price, duration_days, is_active
     from subscription_plans
     where is_active = true
     order by id asc`,
  );
  const pricedPlans: MembershipPlan[] = planRows
    .filter((row) => row.stars_price !== null)
    .map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      starsPrice: asInt(row.stars_price),
      durationDays: asInt(row.duration_days),
      isActive: row.is_active,
      source: "subscription_plans" as const,
    }));
  const planRow =
    pricedPlans.find((row) => row.code === "vip_30d") ??
    pricedPlans.find((row) => row.durationDays === 30) ??
    pricedPlans[0] ??
    null;
  const inactiveHint = planRows[0] ?? null;

  const settingsPrice = pickNumber(records, [
    "vip_stars_price",
    "subscription_stars_price",
    "stars_price",
    "vipStarsPrice",
    "subscriptionStarsPrice",
  ]);
  const envPrice = envNumber("SUBSCRIPTION_STARS_PRICE");
  const settingsDuration = asInt(
    pickNumber(records, ["vip_duration_days", "duration_days", "vipDurationDays", "durationDays"]),
  );

  let plan: MembershipPlan;
  if (planRow) {
    plan = planRow;
  } else if (settingsPrice !== null) {
    plan = {
      id: inactiveHint?.id ?? null,
      code: inactiveHint?.code ?? pickString(records, ["plan_code", "vip_plan_code", "code"]) ?? "vip",
      name: inactiveHint?.name ?? pickString(records, ["plan_name", "vip_plan_name", "name"]) ?? "VIP",
      starsPrice: asInt(settingsPrice),
      durationDays: settingsDuration ?? asInt(inactiveHint?.duration_days),
      isActive: true,
      source: "system_settings",
    };
  } else if (envPrice !== null) {
    plan = {
      id: inactiveHint?.id ?? null,
      code: inactiveHint?.code ?? "vip",
      name: inactiveHint?.name ?? "VIP",
      starsPrice: asInt(envPrice),
      durationDays: settingsDuration,
      isActive: true,
      source: "env",
    };
  } else {
    plan = {
      id: inactiveHint?.id ?? null,
      code: inactiveHint?.code ?? "vip",
      name: inactiveHint?.name ?? "VIP",
      starsPrice: null,
      durationDays: asInt(inactiveHint?.duration_days) ?? settingsDuration,
      isActive: Boolean(inactiveHint?.is_active),
      source: "unset",
    };
  }

  const ruleRow = await sqlOne<{
    id: string;
    version: number;
    plan_code: string | null;
    kind: "percent" | "fixed";
    percent: string | number | null;
    fixed_amount: string | number | null;
    hold_days: number | null;
  }>(
    `select id::text, version, plan_code, kind, percent, fixed_amount, hold_days
     from commission_rules
     where is_active = true
     order by version desc, id desc limit 1`,
  );

  const settingsPercent = pickNumber(records, ["commission_percent", "commissionPercent", "percent"]);
  const settingsFixed = pickNumber(records, ["commission_fixed_amount", "commissionFixedAmount", "fixed_amount"]);
  const settingsHold = asInt(
    pickNumber(records, ["commission_hold_days", "hold_days", "commissionHoldDays", "holdDays"]),
  );
  const envPercent = envNumber("COMMISSION_PERCENT");
  const envHold = asInt(envNumber("COMMISSION_HOLD_DAYS"));

  let commission: CommissionRuleView;
  if (ruleRow) {
    commission = {
      id: ruleRow.id,
      version: ruleRow.version,
      planCode: ruleRow.plan_code,
      kind: ruleRow.kind,
      percent: asNumber(ruleRow.percent),
      fixedAmount: asNumber(ruleRow.fixed_amount),
      holdDays: asInt(ruleRow.hold_days) ?? settingsHold ?? envHold,
      source: "commission_rules",
    };
  } else if (settingsPercent !== null || settingsFixed !== null) {
    commission = {
      id: null,
      version: asInt(pickNumber(records, ["commission_rule_version", "rule_version"])) ?? 1,
      planCode: plan.code,
      kind: settingsFixed !== null && settingsPercent === null ? "fixed" : "percent",
      percent: settingsPercent,
      fixedAmount: settingsFixed,
      holdDays: settingsHold ?? envHold,
      source: "system_settings",
    };
  } else if (envPercent !== null) {
    commission = {
      id: null,
      version: 1,
      planCode: plan.code,
      kind: "percent",
      percent: envPercent,
      fixedAmount: null,
      holdDays: envHold,
      source: "env",
    };
  } else {
    commission = {
      id: null,
      version: null,
      planCode: null,
      kind: null,
      percent: null,
      fixedAmount: null,
      holdDays: settingsHold ?? envHold,
      source: "unset",
    };
  }

  const minPayout =
    pickNumber(records, ["min_payout_stars", "minPayoutStars", "minimum_payout"]) ??
    envNumber("MIN_PAYOUT_STARS");
  const reminderDays = asInt(pickNumber(records, ["expiry_reminder_days", "reminder_days", "expiryReminderDays"]));
  const accessMode = pickString(records, ["vip_access_mode", "vipAccessMode"]);
  const billingMode = pickString(records, ["billing_mode", "billingMode"]);
  const durationDays = plan.durationDays;
  const plans = pricedPlans.length ? pricedPlans : plan.starsPrice !== null ? [plan] : [];

  return {
    plan,
    plans,
    commission,
    minPayoutStars: minPayout,
    holdDays: commission.holdDays ?? settingsHold ?? envHold,
    reminderDays,
    commissionOnRenewals: pickBoolean(records, ["commission_on_renewals", "commissionOnRenewals"], true),
    vipAccessMode: accessMode === "channel_subscription" ? "channel_subscription" : "bot_invoice",
    billingMode: billingMode === "one_time" || durationDays !== 30 ? "one_time" : "subscription",
    vipChannelId: pickChatId(records, ["vip_channel_id", "vipChannelId"]) || env("VIP_CHANNEL_ID") || "",
    labels,
  };
}

export function planConfigured(settings: CommercialSettings): boolean {
  return settings.plans.some((plan) => plan.starsPrice !== null && plan.starsPrice > 0);
}

export function billingModeFor(plan: MembershipPlan): "subscription" | "one_time" {
  return plan.durationDays === 30 ? "subscription" : "one_time";
}

export async function loadPlanByCode(code: string): Promise<MembershipPlan | null> {
  const row = await sqlOne<{
    id: string;
    code: string;
    name: string;
    stars_price: number | null;
    duration_days: number | null;
    is_active: boolean;
  }>(
    `select id::text, code, name, stars_price, duration_days, is_active
     from subscription_plans where code = $1`,
    [code],
  );
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    starsPrice: asInt(row.stars_price),
    durationDays: asInt(row.duration_days),
    isActive: row.is_active,
    source: "subscription_plans",
  };
}

export function commissionConfigured(settings: CommercialSettings): boolean {
  if (settings.commission.kind === "percent") return settings.commission.percent !== null;
  if (settings.commission.kind === "fixed") return settings.commission.fixedAmount !== null;
  return false;
}
