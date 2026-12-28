import { sql, sqlOne } from "@/lib/db";
import { enqueueOwnerLog, type LogCategory } from "@/lib/owner-log";

export type DeskEventType =
  | "signal.proposed"
  | "signal.pending_approval"
  | "signal.approved"
  | "signal.rejected"
  | "signal.edited"
  | "signal.published"
  | "signal.publication_blocked"
  | "signal.entry"
  | "signal.tp1"
  | "signal.tp2"
  | "signal.tp3"
  | "signal.sl"
  | "signal.breakeven"
  | "signal.expired"
  | "signal.cancelled"
  | "signal.invalidated"
  | "signal.ambiguous"
  | "signal.closed"
  | "analysis.completed"
  | "monitor.tick"
  | "broadcast.queued"
  | "broadcast.sent"
  | "backtest.completed";

export type DeskEvent = {
  id?: string;
  type: DeskEventType;
  entity?: string;
  entityId?: string;
  payload: Record<string, unknown>;
  createdAt?: string;
};

type Listener = (event: DeskEvent) => void | Promise<void>;

const listeners: Listener[] = [];

export function onDeskEvent(listener: Listener): () => void {
  listeners.push(listener);
  return () => {
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  };
}

export async function emitDeskEvent(event: DeskEvent): Promise<DeskEvent> {
  const createdAt = new Date().toISOString();
  let id: string | undefined;
  try {
    const row = await sqlOne<{ id: string }>(
      `insert into desk_events (event_type, entity, entity_id, payload)
       values ($1,$2,$3,$4::jsonb) returning id`,
      [event.type, event.entity ?? null, event.entityId ?? null, JSON.stringify(event.payload)],
    );
    id = row?.id;
  } catch {
    // Persistence failure must not hide the in-process event from tests or callers.
  }
  const stored: DeskEvent = { ...event, id, createdAt };
  const category: LogCategory = event.type.startsWith("broadcast")
    ? "broadcasts"
    : event.type.startsWith("signal") || event.type.startsWith("analysis") || event.type.startsWith("monitor") || event.type.startsWith("backtest")
      ? "signals"
      : "health";
  await enqueueOwnerLog(category, `${event.type} ${event.entityId ?? ""} ${JSON.stringify(event.payload)}`.trim());
  for (const listener of listeners) {
    await listener(stored);
  }
  return stored;
}

export async function listDeskEvents(afterId = 0, limit = 50): Promise<DeskEvent[]> {
  const rows = await sql<{
    id: string;
    event_type: DeskEventType;
    entity: string | null;
    entity_id: string | null;
    payload: Record<string, unknown>;
    created_at: string;
  }>(
    `select id, event_type, entity, entity_id, payload, created_at
     from desk_events where id > $1 order by id asc limit $2`,
    [afterId, limit],
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.event_type,
    entity: row.entity ?? undefined,
    entityId: row.entity_id ?? undefined,
    payload: row.payload ?? {},
    createdAt: row.created_at,
  }));
}
