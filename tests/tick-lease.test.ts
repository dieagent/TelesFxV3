import { describe, expect, it } from "vitest";
import { claimJobLease, releaseJobLease } from "@/lib/jobs/lease";
import { sql } from "@/lib/db";

describe("tick lease", () => {
  it("lets only one holder run the market tick at a time", async () => {
    await sql("update job_leases set holder = null, lease_expires_at = null where name = 'market-tick'");
    expect(await claimJobLease("market-tick", "holder-a")).toBe(true);
    expect(await claimJobLease("market-tick", "holder-b")).toBe(false);
    await releaseJobLease("market-tick", "holder-a");
    expect(await claimJobLease("market-tick", "holder-b")).toBe(true);
    await releaseJobLease("market-tick", "holder-b");
  });
});
