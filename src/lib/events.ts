import { sql, sqlOne } from "@/lib/db";
import { enqueueOwnerLog, type LogCategory } from "@/lib/owner-log";

export type DomainEventInput = {
  type: string;
  actorTelegramId?: number | null;
  entity?: string | null;
  entityId?: string | number | null;
  payload?: Record<string, unknown>;
};

export type DomainEventRow = {
  id: string;
  event_type: string;
  actor_telegram_id: string | null;
  entity: string | null;
  entity_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
};

function logCategory(type: string): LogCategory {
  if (type.startsWith("payment.") || type.startsWith("subscription.")) return "payments";
  if (type.startsWith("commission.") || type.startsWith("payout.")) return "commissions";
  if (type.startsWith("referral.") || type.startsWith("membership.") || type.startsWith("vip.")) return "members";
  return "admin";
}

export async function emitEvent(input: DomainEventInput): Promise<DomainEventRow> {
  const row = await sqlOne<DomainEventRow>(
    `insert into domain_events (event_type, actor_telegram_id, entity, entity_id, payload)
     values ($1,$2,$3,$4,$5::jsonb)
     returning id, event_type, actor_telegram_id::text, entity, entity_id, payload, created_at`,
    [
      input.type,
      input.actorTelegramId ?? null,
      input.entity ?? null,
      input.entityId === undefined || input.entityId === null ? null : String(input.entityId),
      JSON.stringify(input.payload ?? {}),
    ],
  );
  if (!row) throw new Error("failed to persist domain event");
  await enqueueOwnerLog(
    logCategory(input.type),
    `${input.type} ${input.entity ?? ""} ${input.entityId ?? ""} ${JSON.stringify(input.payload ?? {})}`.trim(),
  );
  return row;
}

export async function listEvents(limit = 50, typePrefix?: string): Promise<DomainEventRow[]> {
  if (typePrefix) {
    return sql<DomainEventRow>(
      `select id, event_type, actor_telegram_id::text, entity, entity_id, payload, created_at
       from domain_events where event_type like $1 order by id desc limit $2`,
      [`${typePrefix}%`, limit],
    );
  }
  return sql<DomainEventRow>(
    `select id, event_type, actor_telegram_id::text, entity, entity_id, payload, created_at
     from domain_events order by id desc limit $1`,
    [limit],
  );
}
