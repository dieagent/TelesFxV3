import { sql, sqlOne } from "@/lib/db";

export type SignalDraftState = {
  direction?: "LONG" | "SHORT";
  entry?: number;
  stopLoss?: number;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
  publicId?: string;
};

export type BroadcastDraftState = {
  text?: string;
  withCard?: boolean;
  audience?: "all" | "vip" | "free";
  jobId?: string;
};

export type PanelSession = {
  screen: string;
  back: string;
  wait?: string;
  signal?: SignalDraftState;
  broadcast?: BroadcastDraftState;
  userQuery?: string;
  selectedUser?: number;
  planCode?: string;
  copyKey?: string;
};

const EMPTY: PanelSession = { screen: "home", back: "home" };

export async function loadPanelSession(telegramUserId: number): Promise<PanelSession> {
  const row = await sqlOne<{ state: PanelSession }>(
    "select state from owner_panel_sessions where telegram_user_id = $1",
    [telegramUserId],
  );
  return row?.state ? { ...EMPTY, ...row.state } : { ...EMPTY };
}

export async function savePanelSession(telegramUserId: number, state: PanelSession): Promise<void> {
  await sql(
    `insert into owner_panel_sessions (telegram_user_id, state, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (telegram_user_id) do update set state = excluded.state, updated_at = now()`,
    [telegramUserId, JSON.stringify(state)],
  );
}

export async function clearPanelWait(telegramUserId: number): Promise<PanelSession> {
  const state = await loadPanelSession(telegramUserId);
  const next = { ...state, wait: undefined };
  await savePanelSession(telegramUserId, next);
  return next;
}
