import { sqlOne } from "@/lib/db";

const LEASE_SECONDS = 120;

export async function claimJobLease(name: string, holder: string): Promise<boolean> {
  const row = await sqlOne<{ name: string }>(
    `update job_leases
        set holder = $2,
            lease_expires_at = now() + ($3 || ' seconds')::interval,
            updated_at = now()
      where name = $1
        and (lease_expires_at is null or lease_expires_at <= now())
      returning name`,
    [name, holder, String(LEASE_SECONDS)],
  );
  return Boolean(row);
}

/** Long ticks extend their own lease between steps. False means another tick has taken over. */
export async function renewJobLease(name: string, holder: string): Promise<boolean> {
  return Boolean(await sqlOne(
    `update job_leases set lease_expires_at = now() + ($3 || ' seconds')::interval, updated_at = now()
      where name = $1 and holder = $2 returning name`,
    [name, holder, String(LEASE_SECONDS)],
  ));
}

export async function releaseJobLease(name: string, holder: string): Promise<void> {
  await sqlOne(
    `update job_leases
        set holder = null,
            lease_expires_at = now(),
            updated_at = now()
      where name = $1 and holder = $2
      returning name`,
    [name, holder],
  );
}
